# Chapter 12 — Query Optimization and Performance

> **Goal of this chapter:** make slow queries fast, methodically. You will learn how PostgreSQL turns
> SQL into a plan, read `EXPLAIN` and `EXPLAIN ANALYZE` output with confidence, understand the
> statistics behind the planner's estimates and fix bad ones, find the queries that matter with
> `pg_stat_statements`, apply the right fix (an index, a rewrite, a setting, a summary table), remove
> N+1 queries, size connection pools, and keep tables healthy with VACUUM, ANALYZE and autovacuum.
> Every number comes from a 2-million-row lab and from a Node.js client measuring real round trips.
>
> **Prerequisites:** [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md) (§ 6.19 join
> algorithms), [08-Indexes.md](08-Indexes.md), [09-Transactions.md](09-Transactions.md) (MVCC).
> **Next:** [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)

---

## Table of contents

- [12.1 Setup](#121-setup)
- [12.2 A method for performance work](#122-a-method-for-performance-work)
- [12.3 How the planner chooses a plan](#123-how-the-planner-chooses-a-plan)
- [12.4 Reading EXPLAIN](#124-reading-explain)
- [12.5 EXPLAIN ANALYZE and BUFFERS](#125-explain-analyze-and-buffers)
- [12.6 Statistics and row estimates](#126-statistics-and-row-estimates)
- [12.7 Memory: work_mem, sorts and hashes](#127-memory-work_mem-sorts-and-hashes)
- [12.8 Planner cost settings](#128-planner-cost-settings)
- [12.9 Finding the queries that matter](#129-finding-the-queries-that-matter)
- [12.10 Fixing a workload with indexes](#1210-fixing-a-workload-with-indexes)
- [12.11 Query rewriting techniques](#1211-query-rewriting-techniques)
- [12.12 The N+1 query problem, measured](#1212-the-n1-query-problem-measured)
- [12.13 Prepared statements and generic plans](#1213-prepared-statements-and-generic-plans)
- [12.14 Connection pooling](#1214-connection-pooling)
- [12.15 MVCC, bloat and VACUUM](#1215-mvcc-bloat-and-vacuum)
- [12.16 Autovacuum and ANALYZE](#1216-autovacuum-and-analyze)
- [12.17 Long transactions block cleanup](#1217-long-transactions-block-cleanup)
- [12.18 Partitioning (overview)](#1218-partitioning-overview)
- [12.19 Troubleshooting checklist](#1219-troubleshooting-checklist)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 12.1 Setup

🟢 **Essential**

The lab is a generated shop: [sql/12-perf-lab.sql](sql/12-perf-lab.sql) (30-90 seconds, about 400 MB).

```text
┌──────────────┬───────────┬──────┬──────────────────────────────────┐
│ Table        │ Rows      │ Size │ Notes                            │
╞══════════════╪═══════════╪══════╪══════════════════════════════════╡
│ customers    │ 100,000   │ 20   │ country and city are strongly    │
│              │           │ MB   │ correlated (every city is in one │
│              │           │      │ country)                         │
├──────────────┼───────────┼──────┼──────────────────────────────────┤
│ products     │ 10,000    │ 1.4  │ 5 categories                     │
│              │           │ MB   │                                  │
├──────────────┼───────────┼──────┼──────────────────────────────────┤
│ orders       │ 500,000   │ 43   │ 2% pending, 6% shipped, 88%      │
│              │           │ MB   │ delivered, 4% cancelled;         │
│              │           │      │ inserted in time order           │
├──────────────┼───────────┼──────┼──────────────────────────────────┤
│ order_items  │ 1,500,000 │ 158  │ 3 lines per order                │
│              │           │ MB   │                                  │
└──────────────┴───────────┴──────┴──────────────────────────────────┘
```

Indexes on `orders.customer_id`, `orders.placed_at` and `order_items.product_id` are **deliberately missing**:
this chapter discovers that they are needed.

`pg_stat_statements` (section 12.9) must be loaded when the server starts. Recreate the practice container
with it enabled:

```bash
docker rm -f pg-learn
docker run -d --name pg-learn -e POSTGRES_USER=dev -e POSTGRES_PASSWORD=devpassword -e POSTGRES_DB=learn \
  -p 5432:5432 -v pg-learn-data:/var/lib/postgresql/data \
  postgres:17 -c shared_preload_libraries=pg_stat_statements      # data in the volume is kept

docker exec -i pg-learn psql -U dev -d learn < sql/12-perf-lab.sql
docker exec -it pg-learn psql -U dev -d perf_lab
```

Then, **in each database** you want to inspect, run `CREATE EXTENSION pg_stat_statements;` (the extension's view
lives in the database where it is created; reloading the lab drops it). Managed services (RDS, Cloud SQL, Supabase,
Neon) have the library preloaded; you only run the `CREATE EXTENSION`.

As in chapter 8, most plans use `EXPLAIN (ANALYZE, TIMING OFF)` because per-node timing adds large overhead in
containers; `Execution Time` stays accurate. **Your timings will differ**; compare ratios and plan shapes.

---

## 12.2 A method for performance work

🟢 **Essential**

Performance work goes wrong when it starts with guesses ("let's add an index", "let's raise work_mem").
Follow a loop:

```mermaid
flowchart LR
    A["1. Measure<br/>which queries cost the most?<br/>(pg_stat_statements, logs, APM)"] --> B["2. Explain<br/>EXPLAIN (ANALYZE, BUFFERS)<br/>on realistic data"]
    B --> C["3. Diagnose<br/>where is the time and I/O?<br/>are estimates wrong?"]
    C --> D["4. Fix one thing<br/>index, rewrite, statistics,<br/>setting, schema, caching"]
    D --> E["5. Verify<br/>plan and timing,<br/>then re-measure the workload"]
    E --> A
```

Rules of thumb:

- **Total time matters more than single-query time.** A 2 ms query called 50,000 times an hour costs more than a
  2-second report run once a day.
- **Test on production-sized data.** On small tables every plan is a sequential scan and every query is fast.
- **Change one thing at a time**, and keep the before/after numbers.
- **The fastest query is the one you do not run**: N+1 elimination (12.12), caching and summary tables (12.11)
  often beat any index.

---

## 12.3 How the planner chooses a plan

🟡 **Important**

Chapter 1.5 showed the pipeline: parse → analyze → rewrite → **plan** → execute. The planner (also called the
optimizer) generates possible plans and picks the one with the lowest **estimated cost**.

```mermaid
flowchart TD
    Q["SQL query"] --> P["Generate candidate plans<br/>scan methods x join orders x join algorithms"]
    S["Statistics<br/>(pg_class, pg_stats)<br/>row counts, distinct values,<br/>common values, histograms"] --> E
    C["Cost settings<br/>seq_page_cost, random_page_cost,<br/>cpu_*_cost, work_mem ..."] --> E
    P --> E["Estimate rows and cost<br/>for each plan"]
    E --> B["Pick the cheapest plan"]
    B --> X["Executor runs it"]
```

### Cost is an estimate in abstract units

The unit is roughly "the cost of reading one page sequentially". The default parameters:

```text
┌───────────────────┬─────────┬──────────────────────────────────────┐
│ Setting           │ Default │ Meaning                              │
╞═══════════════════╪═════════╪══════════════════════════════════════╡
│ seq_page_cost     │ 1       │ Read one page sequentially           │
├───────────────────┼─────────┼──────────────────────────────────────┤
│ random_page_cost  │ 4       │ Read one page at a random location   │
│                   │         │ (index scans)                        │
├───────────────────┼─────────┼──────────────────────────────────────┤
│ cpu_tuple_cost    │ 0.01    │ Process one row                      │
├───────────────────┼─────────┼──────────────────────────────────────┤
│ cpu_operator_cost │ 0.0025  │ Evaluate one operator or function    │
│                   │         │ (e.g. country = 'Germany')           │
└───────────────────┴─────────┴──────────────────────────────────────┘
```

You can reproduce an estimate by hand:

```sql
EXPLAIN SELECT * FROM customers WHERE country = 'Germany';
```

```text
                           QUERY PLAN
-----------------------------------------------------------------
 Seq Scan on customers  (cost=0.00..2498.00 rows=10103 width=67)
   Filter: (country = 'Germany'::text)
(2 rows)
```

```sql
SELECT relpages, reltuples FROM pg_class WHERE relname = 'customers';
```

```text
 relpages | reltuples
----------+-----------
     1248 |    100000
```

```text
  1,248 pages   x 1      (seq_page_cost)      = 1,248
  100,000 rows  x 0.01   (cpu_tuple_cost)     = 1,000
  100,000 rows  x 0.0025 (cpu_operator_cost)  =   250
                                     total    = 2,498   <- matches cost=..2498.00
```

So the planner's choices depend on **two inputs you control**: accurate **statistics** (12.6) and **cost settings**
that match your hardware (12.8). When either is wrong, it picks bad plans.

---

## 12.4 Reading EXPLAIN

🟢 **Essential**

`EXPLAIN` shows the chosen plan **without running** the query.

```sql
EXPLAIN
SELECT c.full_name, o.id, o.placed_at
FROM customers c JOIN orders o ON o.customer_id = c.id
WHERE c.city = 'Berlin'
ORDER BY o.placed_at DESC
LIMIT 10;
```

```text
                                               QUERY PLAN
---------------------------------------------------------------------------------------------------------
 Limit  (cost=10282.67..10283.84 rows=10 width=30)
   ->  Gather Merge  (cost=10282.67..15194.22 rows=42096 width=30)
         Workers Planned: 2
         ->  Sort  (cost=9282.65..9335.27 rows=21048 width=30)
               Sort Key: o.placed_at DESC
               ->  Parallel Hash Join  (cost=2057.58..8827.81 rows=21048 width=30)
                     Hash Cond: (o.customer_id = c.id)
                     ->  Parallel Seq Scan on orders o  (cost=0.00..6223.33 rows=208333 width=24)
                     ->  Parallel Hash  (cost=1983.29..1983.29 rows=5943 width=22)
                           ->  Parallel Seq Scan on customers c  (cost=0.00..1983.29 rows=5943 width=22)
                                 Filter: (city = 'Berlin'::text)
(11 rows)
```

### How to read it

- A plan is a **tree**. Each `->` is a node; a node's children are indented below it. **Data flows upward**: the
  most indented nodes run first and feed their parents.
- Read **bottom-up, inside-out**: scan Berlin customers into a hash table, scan orders and probe the hash, sort the
  matches by date, merge the parallel workers' sorted streams, keep the first 10.

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Field                    │ Meaning                                 │
╞══════════════════════════╪═════════════════════════════════════════╡
│ cost=10282.67..10283.84  │ Startup cost (before the first row) ..  │
│                          │ total cost (all rows)                   │
├──────────────────────────┼─────────────────────────────────────────┤
│ rows=10                  │ Estimated rows this node outputs (per   │
│                          │ loop)                                   │
├──────────────────────────┼─────────────────────────────────────────┤
│ width=30                 │ Estimated average row size in bytes     │
├──────────────────────────┼─────────────────────────────────────────┤
│ Filter:                  │ Condition applied to rows after reading │
│                          │ them                                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Index Cond: / Hash Cond: │ Condition used by the index / to match  │
│                          │ rows in the join                        │
├──────────────────────────┼─────────────────────────────────────────┤
│ Workers Planned: 2       │ Parallel query: 2 extra processes help  │
└──────────────────────────┴─────────────────────────────────────────┘
```

A high **startup cost** matters for `LIMIT`: a `Sort` must read everything before returning its first row, while
an index scan in the right order can return the first row immediately (chapter 8.8).

### The node types you will see most

```text
┌────────────────────┬──────────────────┬────────────────────────────┐
│ Node               │ What it does     │ Watch for                  │
╞════════════════════╪══════════════════╪════════════════════════════╡
│ Seq Scan           │ Reads the whole  │ Fine for small tables or   │
│                    │ table            │ large fractions;           │
│                    │                  │ suspicious when it returns │
│                    │                  │ few rows                   │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Index Scan / Index │ Reads via an     │ Index Only Scan with high  │
│ Only Scan          │ index (ch 08)    │ Heap Fetches: vacuum       │
│                    │                  │ needed                     │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Bitmap Index Scan  │ Collects         │ Normal for medium          │
│ + Bitmap Heap Scan │ matches, then    │ selectivity                │
│                    │ reads pages in   │                            │
│                    │ order            │                            │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Nested Loop        │ For each outer   │ Great with an index on the │
│                    │ row, look up     │ inner side; terrible with  │
│                    │ inner rows       │ a seq scan inside many     │
│                    │                  │ loops                      │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Hash Join + Hash   │ Builds a hash    │ Batches > 1: hash table    │
│                    │ table from one   │ spilled to disk (12.7)     │
│                    │ side             │                            │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Merge Join         │ Joins two sorted │ Needs sorted inputs        │
│                    │ inputs           │ (indexes or sorts)         │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Sort               │ Sorts rows       │ Sort Method: external      │
│                    │                  │ merge Disk: spilled (12.7) │
├────────────────────┼──────────────────┼────────────────────────────┤
│ HashAggregate /    │ GROUP BY         │ Batches > 1 for            │
│ GroupAggregate     │                  │ HashAggregate: spilled     │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Limit              │ Stops after N    │ Good with an ordered index │
│                    │ rows             │ below it                   │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Gather / Gather    │ Collects rows    │ Normal for large scans     │
│ Merge              │ from parallel    │                            │
│                    │ workers          │                            │
├────────────────────┼──────────────────┼────────────────────────────┤
│ Memoize (14+)      │ Caches           │ Good sign for repeated     │
│                    │ inner-side       │ lookups                    │
│                    │ results of a     │                            │
│                    │ nested loop      │                            │
├────────────────────┼──────────────────┼────────────────────────────┤
│ SubPlan / InitPlan │ A subquery       │ SubPlan with large loops:  │
│                    │ executed per row │ consider a join (12.11)    │
│                    │ / once           │                            │
└────────────────────┴──────────────────┴────────────────────────────┘
```

---

## 12.5 EXPLAIN ANALYZE and BUFFERS

🟢 **Essential**

`EXPLAIN ANALYZE` **runs** the query and adds what actually happened. `BUFFERS` adds how many 8 kB pages were
touched:

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT count(*) FROM orders WHERE customer_id = 4242;
```

```text
                                                           QUERY PLAN
--------------------------------------------------------------------------------------------------------------------------------
 Finalize Aggregate  (cost=7744.39..7744.40 rows=1 width=8) (actual time=26.692..34.589 rows=1 loops=1)
   Buffers: shared hit=3443 read=697
   ->  Gather  (cost=7744.17..7744.38 rows=2 width=8) (actual time=26.495..34.565 rows=3 loops=1)
         Workers Planned: 2
         Workers Launched: 2
         Buffers: shared hit=3443 read=697
         ->  Partial Aggregate  (cost=6744.17..6744.18 rows=1 width=8) (actual time=21.127..21.136 rows=1 loops=3)
               Buffers: shared hit=3443 read=697
               ->  Parallel Seq Scan on orders  (cost=0.00..6744.17 rows=2 width=0) (actual time=15.426..21.091 rows=1 loops=3)
                     Filter: (customer_id = 4242)
                     Rows Removed by Filter: 166666
                     Buffers: shared hit=3443 read=697
 Planning:
   Buffers: shared hit=6
 Planning Time: 0.107 ms
 Execution Time: 34.642 ms
(16 rows)
```

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Field                   │ Meaning                                  │
╞═════════════════════════╪══════════════════════════════════════════╡
│ actual                  │ Milliseconds to the first row .. to the  │
│ time=15.426..21.091     │ last row (per loop)                      │
├─────────────────────────┼──────────────────────────────────────────┤
│ rows=1 loops=3          │ Rows per loop, and how many times the    │
│                         │ node ran (3 parallel processes). Total = │
│                         │ rows x loops                             │
├─────────────────────────┼──────────────────────────────────────────┤
│ Rows Removed by Filter: │ Rows read and discarded (per loop):      │
│ 166666                  │ 500,000 rows read to find 5              │
├─────────────────────────┼──────────────────────────────────────────┤
│ Buffers: shared         │ Pages found in PostgreSQL's cache        │
│ hit=3443                │ (shared_buffers)                         │
├─────────────────────────┼──────────────────────────────────────────┤
│ read=697                │ Pages read from the operating system     │
│                         │ (disk or OS cache)                       │
├─────────────────────────┼──────────────────────────────────────────┤
│ Planning Time /         │ Time to plan / to run, excluding sending │
│ Execution Time          │ results to the client                    │
└─────────────────────────┴──────────────────────────────────────────┘
```

The diagnosis writes itself: **4,140 pages read and 500,000 rows filtered to return 5 rows**. That is the
signature of a missing index (fixed in 12.10). `BUFFERS` is the most hardware-independent measure: fewer pages
touched almost always means faster.

### Estimated vs actual rows

Compare `rows=` in the cost part with `rows=` in the actual part, node by node. A large mismatch (10x or more)
means the planner chose the plan based on wrong numbers. The first node where estimates go wrong is usually where
the problem starts (12.6).

### ⚠️ EXPLAIN ANALYZE runs the statement

For `INSERT`, `UPDATE` and `DELETE`, the changes really happen. Wrap them in a transaction:

```sql
BEGIN;
EXPLAIN (ANALYZE) UPDATE products SET price = price * 1.01 WHERE category = 'toys';
ROLLBACK;
```

```text
 Update on products  (cost=0.00..231.00 rows=0 width=0) (actual time=56.343..56.348 rows=0 loops=1)
   ->  Seq Scan on products  (cost=0.00..231.00 rows=2000 width=22) (actual time=0.049..6.508 rows=2000 loops=1)
         Filter: (category = 'toys'::text)
         Rows Removed by Filter: 8000
 Execution Time: 56.429 ms
```

### Useful options

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Option        │ Adds                                               │
╞═══════════════╪════════════════════════════════════════════════════╡
│ ANALYZE       │ Runs the query; actual times and rows              │
├───────────────┼────────────────────────────────────────────────────┤
│ BUFFERS       │ Pages hit/read/dirtied/written (shown by default   │
│               │ with ANALYZE in PostgreSQL 18)                     │
├───────────────┼────────────────────────────────────────────────────┤
│ TIMING OFF    │ Skips per-node timing (less overhead, Execution    │
│               │ Time still accurate)                               │
├───────────────┼────────────────────────────────────────────────────┤
│ COSTS OFF     │ Hides estimates (shorter output for documentation) │
├───────────────┼────────────────────────────────────────────────────┤
│ VERBOSE       │ Output columns of every node, schema-qualified     │
│               │ names                                              │
├───────────────┼────────────────────────────────────────────────────┤
│ SETTINGS      │ Planner settings that differ from defaults         │
├───────────────┼────────────────────────────────────────────────────┤
│ WAL           │ WAL records generated (for writes)                 │
├───────────────┼────────────────────────────────────────────────────┤
│ SERIALIZE     │ Time to convert results to text/binary for the     │
│ (17+)         │ client                                             │
├───────────────┼────────────────────────────────────────────────────┤
│ FORMAT JSON   │ Machine-readable, for visualizers                  │
└───────────────┴────────────────────────────────────────────────────┘
```

Paste plans into a visualizer such as **explain.dalibo.com** or **explain.depesz.com** to see the slowest nodes
highlighted. (Remove sensitive values from queries first: these are public sites.)

---

## 12.6 Statistics and row estimates

🟡 **Important** — wrong estimates are the most common cause of bad plans.

### What PostgreSQL knows about your data

`ANALYZE` (run by autovacuum, 12.16) samples each table and stores per-column statistics in `pg_stats`:

```sql
SELECT attname, n_distinct, most_common_vals, most_common_freqs
FROM pg_stats WHERE tablename = 'customers' AND attname IN ('country', 'city') ORDER BY attname;
```

```text
 attname | n_distinct |                             most_common_vals                             |                                            most_common_freqs
---------+------------+--------------------------------------------------------------------------+---------------------------------------------------------------------------------------------------------
 city    |         10 | {Berlin,Austin,Pune,Osaka,London,Mumbai,Bengaluru,Toronto,Recife,Boston} | {0.10233333,0.102233335,0.1018,0.10046667,0.100033335,0.0997,0.09933333,0.098966666,0.0982,0.096933335}
 country |          7 | {India,USA,Germany,Japan,UK,Canada,Brazil}                               | {0.30083334,0.19916667,0.10233333,0.10046667,0.100033335,0.098966666,0.0982}
(2 rows)
```

```text
┌───────────────────────┬────────────────────────┬───────────────────┐
│ Statistic             │ Meaning                │ Used for          │
╞═══════════════════════╪════════════════════════╪═══════════════════╡
│ null_frac             │ Fraction of NULLs      │ IS NULL estimates │
├───────────────────────┼────────────────────────┼───────────────────┤
│ n_distinct            │ Distinct values        │ GROUP BY, joins,  │
│                       │ (negative = fraction   │ = estimates       │
│                       │ of rows, -1 = all      │                   │
│                       │ unique)                │                   │
├───────────────────────┼────────────────────────┼───────────────────┤
│ most_common_vals /    │ The most frequent      │ = 'value'         │
│ most_common_freqs     │ values and their       │ estimates for     │
│                       │ frequencies            │ common values     │
├───────────────────────┼────────────────────────┼───────────────────┤
│ histogram_bounds      │ Value distribution of  │ Range estimates   │
│                       │ the rest               │ (<, >, BETWEEN)   │
├───────────────────────┼────────────────────────┼───────────────────┤
│ correlation           │ Physical order vs      │ Index scan cost;  │
│                       │ value order (-1..1)    │ BRIN suitability  │
│                       │                        │ (ch 08.17)        │
├───────────────────────┼────────────────────────┼───────────────────┤
│ reltuples / relpages  │ Table size             │ Scaling           │
│ (pg_class)            │                        │ everything        │
└───────────────────────┴────────────────────────┴───────────────────┘
```

`city = 'Berlin'` is estimated from `most_common_freqs`: 0.102 x 100,000 = 10,233 rows (actual: 10,000).

### The correlated-columns problem

PostgreSQL assumes conditions on different columns are **independent**, and multiplies their selectivities:

```sql
EXPLAIN (ANALYZE, TIMING OFF) SELECT count(*) FROM customers WHERE country = 'India' AND city = 'Pune';
```

```text
   ->  Seq Scan on customers  (cost=0.00..2748.00 rows=2895 width=0) (actual rows=10000 loops=1)
         Filter: ((country = 'India'::text) AND (city = 'Pune'::text))
```

`P(India) x P(Pune)` = 0.30 x 0.10 = 3%, so 2,895 rows are expected, but every Pune customer is in India: the real
answer is 10,000. The impossible combination is estimated almost the same:

```sql
EXPLAIN (ANALYZE, TIMING OFF) SELECT count(*) FROM customers WHERE country = 'India' AND city = 'Berlin';
```

```text
   ->  Seq Scan on customers  (cost=0.00..2748.00 rows=2957 width=0) (actual rows=0 loops=1)
```

Here a sequential scan is right either way, but in a larger query, an estimate that is 3x or 3,000x off decides
between nested loop and hash join, and between "use this index" and "scan everything".

### Extended statistics

Tell PostgreSQL that the columns are related:

```sql
CREATE STATISTICS customers_country_city (dependencies, mcv) ON country, city FROM customers;
ANALYZE customers;
```

```text
 country = 'India' AND city = 'Pune'    ->  rows=10217   (actual 10000)
 country = 'India' AND city = 'Berlin'  ->  rows=1       (actual 0)
```

```text
┌───────────────┬──────────────────────┬─────────────────────────────┐
│ Kind          │ Captures             │ Helps with                  │
╞═══════════════╪══════════════════════╪═════════════════════════════╡
│ dependencies  │ "city determines     │ WHERE a = x AND b = y on    │
│               │ country"             │ functionally dependent      │
│               │                      │ columns                     │
├───────────────┼──────────────────────┼─────────────────────────────┤
│ ndistinct     │ Distinct             │ GROUP BY a, b estimates     │
│               │ combinations of the  │                             │
│               │ columns              │                             │
├───────────────┼──────────────────────┼─────────────────────────────┤
│ mcv           │ Most common value    │ Equality on several columns │
│               │ combinations         │ with skewed data            │
└───────────────┴──────────────────────┴─────────────────────────────┘
```

Typical candidates: (country, city), (category, subcategory), (tenant_id, status), (make, model).

### Other ways to improve estimates

- **Run `ANALYZE`** after bulk loads and big migrations (chapter 8.13 showed a stale estimate of 687 vs 10).
- **Raise the statistics target** for skewed columns: `ALTER TABLE orders ALTER COLUMN status SET STATISTICS 1000;
  ANALYZE orders;` (default `default_statistics_target = 100`).
- **Expression indexes** collect statistics on their expression (`lower(email)`, `(attributes->>'brand')`).
- **Avoid functions on columns in `WHERE`** (`date(placed_at) = ...`): beyond blocking indexes, the planner falls
  back to a default guess for most function results.

---

## 12.7 Memory: work_mem, sorts and hashes

🟡 **Important**

Sorts, hash joins and hash aggregates use memory up to **`work_mem`** (default **4 MB**) per operation. Beyond it,
they **spill to temporary files** on disk.

```sql
SHOW work_mem;     -- 4MB
EXPLAIN (ANALYZE, TIMING OFF) SELECT customer_id, placed_at FROM orders ORDER BY customer_id, placed_at;
```

```text
 Sort  (cost=65015.92..66265.92 rows=500000 width=16) (actual rows=500000 loops=1)
   Sort Key: customer_id, placed_at
   Sort Method: external merge  Disk: 12728kB
```

```sql
SET work_mem = '64MB';
```

```text
 Sort  (cost=56468.92..57718.92 rows=500000 width=16) (actual rows=500000 loops=1)
   Sort Key: customer_id, placed_at
   Sort Method: quicksort  Memory: 27914kB
```

Hash joins report spills as **batches**:

```text
 work_mem = 1MB:   Buckets: 65536   Batches: 4  Memory Usage: 1705kB    Execution Time: 369.170 ms
 work_mem = 4MB:   Buckets: 131072  Batches: 1  Memory Usage: 5790kB    Execution Time: 261.301 ms
```

In this test, the spilled sort was not slower (both about 390 ms), because the temporary files stayed in the
operating system's cache; the hash join was 40% slower with 4 batches. On busy servers with real disk I/O, spills
hurt more.

### Setting work_mem safely

⚠️ `work_mem` is **per operation, per connection**, not per server. One complex query can use it several times
(each sort and hash), and every connection can do this at once. `work_mem = 256MB` with 100 connections can ask for
tens of gigabytes and push the server into swap or the out-of-memory killer.

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Approach           │ How                                           │
╞════════════════════╪═══════════════════════════════════════════════╡
│ Keep a moderate    │ 4-64 MB depending on RAM and connection count │
│ global value       │                                               │
├────────────────────┼───────────────────────────────────────────────┤
│ Raise it for one   │ SET LOCAL work_mem = '256MB'; inside the      │
│ heavy query        │ transaction that runs the report              │
├────────────────────┼───────────────────────────────────────────────┤
│ Raise it for a     │ ALTER ROLE reporting SET work_mem = '128MB';  │
│ reporting role     │                                               │
├────────────────────┼───────────────────────────────────────────────┤
│ Find spills        │ log_temp_files = 0 logs every temp file;      │
│                    │ pg_stat_statements has temp_blks_written      │
└────────────────────┴───────────────────────────────────────────────┘
```

`maintenance_work_mem` (default 64 MB) is the separate budget for `CREATE INDEX`, `VACUUM` and `ALTER TABLE ... ADD
FOREIGN KEY`; raising it (for example to 1 GB in a session) speeds up index builds considerably.

---

## 12.8 Planner cost settings

🟡 **Important**

### random_page_cost and SSDs

The default `random_page_cost = 4` assumes random reads are 4x more expensive than sequential ones, which was
calibrated for spinning disks. On SSDs and cloud storage the gap is much smaller, so with the default the planner
undervalues index scans.

The dashboard query from the exercise (June revenue by category, 30,000 orders with an index on `placed_at`):

```text
┌───────────────────┬─────────────────────────────────────────┬──────┐
│ random_page_cost  │ Plan chosen                             │ Time │
╞═══════════════════╪═════════════════════════════════════════╪══════╡
│ 4 (default)       │ Hash join with a parallel seq scan of   │ 140  │
│                   │ all 1.5M order_items                    │ ms   │
├───────────────────┼─────────────────────────────────────────┼──────┤
│ 1.1               │ Nested loop: index scan on              │ 52   │
│                   │ orders_placed_at_idx, then              │ ms   │
│                   │ order_items_pkey lookups                │      │
└───────────────────┴─────────────────────────────────────────┴──────┘
```

```text
 Nested Loop (actual rows=14323 loops=3)
   ->  ... Bitmap Index Scan on orders_placed_at_idx (actual rows=14982 loops=1)
   ->  Index Scan using order_items_pkey on order_items oi (actual rows=3 loops=14323)
         Index Cond: (order_id = o.id)
 Execution Time: 54.860 ms
```

The planner was not "wrong"; its cost model was configured for different hardware. For SSD-backed servers, a
`random_page_cost` of 1.1-2 is the common recommendation (many managed services already lower it; check
`SHOW random_page_cost;`).

### The main settings, briefly

```text
┌───────────────────────────┬─────────┬──────────────────────────────┐
│ Setting                   │ Default │ Guidance for application     │
│                           │         │ developers                   │
╞═══════════════════════════╪═════════╪══════════════════════════════╡
│ shared_buffers            │ 128MB   │ About 25% of RAM on a        │
│                           │         │ dedicated server (managed    │
│                           │         │ services set it)             │
├───────────────────────────┼─────────┼──────────────────────────────┤
│ effective_cache_size      │ 4GB     │ Planner hint: about 50-75%   │
│                           │         │ of RAM (total memory         │
│                           │         │ available for caching)       │
├───────────────────────────┼─────────┼──────────────────────────────┤
│ work_mem                  │ 4MB     │ Per sort/hash operation, per │
│                           │         │ connection (12.7)            │
├───────────────────────────┼─────────┼──────────────────────────────┤
│ maintenance_work_mem      │ 64MB    │ Index builds and vacuum;     │
│                           │         │ raise per session for big    │
│                           │         │ jobs                         │
├───────────────────────────┼─────────┼──────────────────────────────┤
│ random_page_cost          │ 4       │ 1.1-2 on SSD                 │
├───────────────────────────┼─────────┼──────────────────────────────┤
│ default_statistics_target │ 100     │ Raise per column for skewed  │
│                           │         │ data (12.6)                  │
├───────────────────────────┼─────────┼──────────────────────────────┤
│ max_connections           │ 100     │ Keep modest; use a pooler    │
│                           │         │ (12.14)                      │
├───────────────────────────┼─────────┼──────────────────────────────┤
│ max_parallel_workers_per_ │ 2       │ Parallelism for big scans;   │
│ gather                    │         │ mostly matters for reports   │
└───────────────────────────┴─────────┴──────────────────────────────┘
```

### Do not "fix" queries with enable_* switches in production

`SET enable_seqscan = off` (or `enable_hashjoin`, `enable_nestloop`) is useful for **experiments** ("what would the
plan cost with the index?"), as used in chapter 10's exercise. In application code it is a trap: it applies to every
query in the session, and it hides the real problem (statistics, cost settings, a missing index). Fix the inputs to
the planner instead.

---

## 12.9 Finding the queries that matter

🟢 **Essential**

### pg_stat_statements

`pg_stat_statements` aggregates statistics for every **normalized** query (constants replaced by `$1`, `$2`), so
`customer_id = 101` and `customer_id = 202` count as one query.

```sql
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SELECT pg_stat_statements_reset();       -- start a clean measurement
-- ... run the application workload ...
```

The query to keep in your toolbox:

```sql
SELECT calls,
       round(total_exec_time::numeric, 1)          AS total_ms,
       round(mean_exec_time::numeric, 2)           AS mean_ms,
       rows,
       shared_blks_hit + shared_blks_read          AS blocks,
       left(regexp_replace(query, '\s+', ' ', 'g'), 70) AS query
FROM pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
ORDER BY total_exec_time DESC
LIMIT 10;
```

After a simulated workload on the lab (a "my orders" page, a product sales lookup, a daily count, and primary-key
lookups):

```text
 calls | total_ms | mean_ms | rows | blocks |                                 query
-------+----------+---------+------+--------+------------------------------------------------------------------------
     3 |    203.4 |   67.79 |    3 |  37500 | SELECT sum(oi.quantity) FROM order_items oi WHERE oi.product_id = $1
     5 |    165.3 |   33.07 |   30 |  21270 | SELECT o.id, o.status, o.placed_at FROM orders o WHERE o.customer_id =
     2 |     66.0 |   33.02 |    2 |   8280 | SELECT count(*) FROM orders WHERE placed_at >= $1 AND placed_at < $2
     4 |      0.1 |    0.03 |    4 |     15 | SELECT * FROM customers WHERE id = $1
(4 rows)
```

The `blocks` per row returned is the giveaway: 37,500 blocks to compute 3 sums, 21,270 blocks for 30 rows.

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Sort by                       │ Finds                              │
╞═══════════════════════════════╪════════════════════════════════════╡
│ total_exec_time               │ Where the database spends its time │
│                               │ overall: optimize these first      │
├───────────────────────────────┼────────────────────────────────────┤
│ mean_exec_time (with calls >  │ Individually slow queries          │
│ some minimum)                 │ (user-facing latency)              │
├───────────────────────────────┼────────────────────────────────────┤
│ calls                         │ Chatty code: N+1 loops, missing    │
│                               │ caching                            │
├───────────────────────────────┼────────────────────────────────────┤
│ shared_blks_read +            │ I/O-heavy queries and work_mem     │
│ temp_blks_written             │ spills                             │
├───────────────────────────────┼────────────────────────────────────┤
│ rows / calls                  │ Queries returning far more rows    │
│                               │ than the UI shows                  │
└───────────────────────────────┴────────────────────────────────────┘
```

### Tables that are scanned sequentially

```sql
SELECT relname, seq_scan, seq_tup_read, idx_scan,
       CASE WHEN seq_scan > 0 THEN seq_tup_read / seq_scan END AS avg_rows_per_seq_scan
FROM pg_stat_user_tables ORDER BY seq_tup_read DESC;
```

```text
   relname   | seq_scan | seq_tup_read | idx_scan | avg_rows_per_seq_scan
-------------+----------+--------------+----------+-----------------------
 order_items |        6 |      2737200 |        0 |                456200
 orders      |       14 |      1719965 |        0 |                122854
 customers   |        0 |            0 |        0 |
 products    |        0 |            0 |        0 |
```

Large tables with many sequential scans and few index scans are where indexes are missing. (`idx_scan` on
`customers` is 0 here because these counters had just been reset with `pg_stat_reset()`.)

### Logs: slow statements and their plans

```sql
-- Log every statement slower than 500 ms (set in postgresql.conf or per database / role)
ALTER DATABASE perf_lab SET log_min_duration_statement = '500ms';
```

The **auto_explain** module logs the **plan** of slow statements automatically, which is invaluable when a query is
slow only sometimes:

```sql
LOAD 'auto_explain';                         -- or preload it via shared_preload_libraries
SET auto_explain.log_min_duration = 0;       -- demo: log every statement
SET client_min_messages = log;               -- demo: show the log line in psql
SELECT count(*) FROM orders WHERE customer_id = 9;
```

```text
LOG:  duration: 0.064 ms  plan:
Query Text: SELECT count(*) FROM orders WHERE customer_id = 9;
Aggregate  (cost=4.54..4.55 rows=1 width=8)
  ->  Index Only Scan using orders_customer_id_placed_at_idx on orders  (cost=0.42..4.53 rows=6 width=0)
        Index Cond: (customer_id = 9)
```

In production, set `auto_explain.log_min_duration` to something like `'1s'` and leave `log_analyze` off (it adds
overhead to every query).

### What is running right now

`pg_stat_activity` (chapter 9.16) shows live queries, their duration and what they wait for:

```sql
SELECT pid, now() - query_start AS running_for, state, wait_event_type, left(query, 60) AS query
FROM pg_stat_activity
WHERE state <> 'idle' AND pid <> pg_backend_pid()
ORDER BY running_for DESC;
```

---

## 12.10 Fixing a workload with indexes

🟢 **Essential**

The three expensive queries from 12.9 map directly to indexes (chapter 8 explains each design):

```sql
CREATE INDEX orders_customer_id_placed_at_idx ON orders (customer_id, placed_at DESC);   -- "my orders" page
CREATE INDEX order_items_product_id_idx       ON order_items (product_id);               -- sales per product
CREATE INDEX orders_placed_at_idx             ON orders (placed_at);                     -- daily counts
```

The same workload, re-measured:

```text
 calls | total_ms | mean_ms | rows | blocks |                                 query
-------+----------+---------+------+--------+------------------------------------------------------------------------
     3 |      1.2 |    0.42 |    3 |    481 | SELECT sum(oi.quantity) FROM order_items oi WHERE oi.product_id = $1
     2 |      0.2 |    0.12 |    2 |     11 | SELECT count(*) FROM orders WHERE placed_at >= $1 AND placed_at < $2
     5 |      0.2 |    0.04 |   30 |     44 | SELECT o.id, o.status, o.placed_at FROM orders o WHERE o.customer_id =
(3 rows)
```

```text
┌───────────────────┬─────────┬─────────┬────────────────────────┐
│ Query             │ Before  │ After   │ Blocks before -> after │
╞═══════════════════╪═════════╪═════════╪════════════════════════╡
│ Sales per product │ 67.8 ms │ 0.42 ms │ 37,500 -> 481          │
├───────────────────┼─────────┼─────────┼────────────────────────┤
│ My orders page    │ 33.1 ms │ 0.04 ms │ 21,270 -> 44           │
├───────────────────┼─────────┼─────────┼────────────────────────┤
│ Orders per day    │ 33.0 ms │ 0.12 ms │ 8,280 -> 11            │
└───────────────────┴─────────┴─────────┴────────────────────────┘
```

Three indexes, a 100-800x improvement, found in minutes by measuring instead of guessing. In production, create them
`CONCURRENTLY` (chapter 8.6).

---

## 12.11 Query rewriting techniques

🟡 **Important**

When the plan is reasonable but the query asks for the wrong work, rewrite it.

### Counting large tables

```sql
\timing on
SELECT count(*) FROM order_items;                                     -- 1500000, 55 ms
SELECT reltuples::bigint AS estimated_rows FROM pg_class WHERE relname = 'order_items';   -- 1500000, instant
```

`count(*)` must visit every row (MVCC: visibility is per row). An exact count over millions of rows on every page
load is expensive; for "about 1.5M results" UI text, the estimate from `pg_class` (kept fresh by autovacuum) or a
cached counter is enough. For filtered counts, an `EXPLAIN` estimate can also serve ("~10,000 results").

### EXISTS instead of count(*) > 0

```sql
:E SELECT count(*) > 0 AS has_orders FROM orders WHERE customer_id = 101;     -- counts all 5 orders
:E SELECT EXISTS (SELECT 1 FROM orders WHERE customer_id = 101) AS has_orders;
```

```text
 Result (actual rows=1 loops=1)
   InitPlan 1
     ->  Index Only Scan using orders_customer_id_placed_at_idx on orders (actual rows=1 loops=1)
           Index Cond: (customer_id = 101)
 Execution Time: 0.025 ms
```

`EXISTS` stops at the first match (`actual rows=1`). For a customer with 50,000 orders, the difference is large.

### OR across columns needs an index for every branch

```sql
:E SELECT count(*) FROM orders WHERE customer_id = 101 OR status = 'pending';
```

Without an index usable for `status = 'pending'`: parallel sequential scan, 35 ms. Add a partial index for the rare
value (chapter 8.11), and PostgreSQL combines both indexes:

```sql
CREATE INDEX orders_pending_idx ON orders (id) WHERE status = 'pending';
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Bitmap Heap Scan on orders (actual rows=10087 loops=1)
         Recheck Cond: ((customer_id = 101) OR (status = 'pending'::text))
         ->  BitmapOr (actual rows=0 loops=1)
               ->  Bitmap Index Scan on orders_customer_id_placed_at_idx (actual rows=5 loops=1)
               ->  Bitmap Index Scan on orders_pending_idx (actual rows=10082 loops=1)
 Execution Time: 9.074 ms
```

When `BitmapOr` is not possible, rewriting `A OR B` as `SELECT ... WHERE A UNION SELECT ... WHERE B` lets each branch
use its own plan.

### Top N per group: LATERAL vs window function

For the 3 latest orders of 50 customers, both are fast with the right index, but they work differently:

```text
 row_number() OVER (...):  Bitmap Heap Scan (actual rows=256) -> Sort -> WindowAgg      0.555 ms
 CROSS JOIN LATERAL ... LIMIT 3:
   Nested Loop (actual rows=144 loops=1)
     ->  Index Only Scan using customers_pkey on customers c (actual rows=50 loops=1)
     ->  Limit (actual rows=3 loops=50)
           ->  Index Scan using orders_customer_id_placed_at_idx on orders o (actual rows=3 loops=50)   0.250 ms
```

The window version reads **all** orders of those customers (256) and ranks them; `LATERAL` reads exactly 3 per customer
(150). With customers who have thousands of orders, `LATERAL` wins by orders of magnitude (chapter 6.16). (PostgreSQL 15+
shows `Run Condition` on the WindowAgg, which stops ranking early but still reads every row.)

### Lists of IDs: = ANY

```sql
:E SELECT count(*) FROM orders WHERE customer_id = ANY (ARRAY(SELECT generate_series(1, 1000)));
```

```text
   ->  Index Only Scan using orders_customer_id_placed_at_idx on orders (actual rows=4991 loops=1)
         Index Cond: (customer_id = ANY ((InitPlan 1).col1))
 Execution Time: 1.082 ms
```

One parameter, any number of IDs, one index scan (chapter 6.15). Prefer it to building `IN (1, 2, 3, ...)` strings,
which create a different normalized query for every list length in `pg_stat_statements`.

### Correlated subquery vs join: measure, do not assume

```text
 Correlated subquery (SubPlan, loops=10000, index-only scans):  61.5 ms
 LEFT JOIN + GROUP BY (parallel hash join):                     70.1 ms
```

Counting orders for the 10,000 Osaka customers: the "inefficient-looking" correlated subquery was slightly faster,
because each of its 10,000 loops was a 2-page index-only scan. Rewrite rules are heuristics; `EXPLAIN ANALYZE` decides.

### Pre-aggregate what dashboards ask for repeatedly

"Revenue by category for June" joins 30,000 orders to 90,000 order items. With good indexes and settings it still takes
about 50 ms, every time anyone opens the dashboard. A summary table (or materialized view, chapter 11.6), refreshed by a
job:

```sql
CREATE TABLE daily_category_revenue AS
SELECT o.placed_at::date AS day, p.category, sum(oi.quantity * oi.unit_price) AS revenue
FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
WHERE o.status <> 'cancelled'
GROUP BY 1, 2;
ALTER TABLE daily_category_revenue ADD PRIMARY KEY (day, category);

SELECT category, sum(revenue) AS revenue
FROM daily_category_revenue
WHERE day >= '2026-06-01' AND day < '2026-07-01'
GROUP BY category ORDER BY revenue DESC;          -- Time: 0.759 ms
```

The same five numbers in under 1 ms: 5,010 small rows instead of 1.5 million.

### Rewrite cheat sheet

```text
┌───────────────────────────┬──────────────────────────────┬─────────┐
│ Pattern                   │ Rewrite                      │ Chapter │
╞═══════════════════════════╪══════════════════════════════╪═════════╡
│ WHERE date(col) = $1 /    │ WHERE col >= $1 AND col < $1 │ 08.13   │
│ extract(...) = $1         │ + interval                   │         │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ WHERE lower(col) = $1     │ Expression index, or store   │ 08.12   │
│ without an expression     │ normalized values            │         │
│ index                     │                              │         │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ NOT IN (subquery)         │ NOT EXISTS                   │ 06.14   │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ count(*) > 0              │ EXISTS                       │ 12.11   │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ Exact count(*) of a huge  │ reltuples estimate, cached   │ 12.11   │
│ table for UI              │ counter                      │         │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ OFFSET 100000             │ Keyset pagination            │ 08.8    │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ SELECT * returning wide   │ Select only needed columns   │ 08.10   │
│ rows                      │ (enables index-only scans)   │         │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ Top N per group over big  │ LATERAL + LIMIT with an      │ 06.16   │
│ groups                    │ index                        │         │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ Many queries in a loop    │ JOIN, = ANY($1), or JSON     │ 12.12   │
│                           │ aggregation                  │         │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ Joining two child tables  │ Pre-aggregate each child     │ 06.12   │
│ then aggregating          │                              │         │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ Heavy repeated aggregates │ Summary table or             │ 11.6    │
│                           │ materialized view            │         │
├───────────────────────────┼──────────────────────────────┼─────────┤
│ Large IN lists built as   │ = ANY($1::bigint[])          │ 06.15   │
│ strings                   │                              │         │
└───────────────────────────┴──────────────────────────────┴─────────┘
```

---

## 12.12 The N+1 query problem, measured

🟢 **Essential**

Chapter 6.18 explained N+1. Here it is measured from Node.js with the `pg` driver, on the same machine as the database
(network latency about as low as it gets). The page shows the 218 orders of 40 customers with their items:

```ts
// N+1: one query for the orders, then one per order
const orders = (await pool.query('SELECT id FROM orders WHERE customer_id BETWEEN 1 AND 40 ORDER BY id')).rows;
for (const o of orders) {
  await pool.query('SELECT product_id, quantity FROM order_items WHERE order_id = $1', [o.id]);
}

// Batched: one query for all items
await pool.query('SELECT order_id, product_id, quantity FROM order_items WHERE order_id = ANY($1)',
                 [orders.map((o) => o.id)]);

// Single join
await pool.query(`SELECT o.id, oi.product_id, oi.quantity
                  FROM orders o JOIN order_items oi ON oi.order_id = o.id
                  WHERE o.customer_id BETWEEN 1 AND 40`);
```

```text
orders on the page: 218
N+1 loop:           219 queries, 108.3 ms
batched = ANY($1): 2 queries, 6.5 ms
single JOIN:        1 query,  5.2 ms
N+1 in parallel:    219 queries, 92.3 ms (pool of 10)
```

And what `pg_stat_statements` saw (the N+1 query ran 654 times: warm-up, sequential and parallel runs):

```text
┌───────┬──────────┬─────────┬───────────────────────────────────────┐
│ calls │ total_ms │ mean_ms │ query                                 │
╞═══════╪══════════╪═════════╪═══════════════════════════════════════╡
│ 654   │ 32.72    │ 0.050   │ SELECT product_id, quantity FROM      │
│       │          │         │ order_items WHERE order_id = $1       │
├───────┼──────────┼─────────┼───────────────────────────────────────┤
│ 1     │ 2.27     │ 2.267   │ SELECT o.id, oi.product_id,           │
│       │          │         │ oi.quantity FROM orders o JOIN        │
│       │          │         │ order_items oi ...                    │
├───────┼──────────┼─────────┼───────────────────────────────────────┤
│ 1     │ 2.13     │ 2.129   │ SELECT order_id, product_id, quantity │
│       │          │         │ FROM order_items WHERE order_id =     │
│       │          │         │ ANY($1)                               │
└───────┴──────────┴─────────┴───────────────────────────────────────┘
```

The lesson is in the gap: each N+1 query took **0.05 ms inside the database**, yet the loop took **108 ms**. Almost all
the time is **round trips**: driver work, network, scheduling. Over a real network (0.5-2 ms per round trip between an
app server and a managed database) the loop becomes 100-400 ms; across regions, seconds. Running the loop in parallel
barely helps (92 ms), and it occupies every pooled connection.

How to spot N+1 in practice:

- `pg_stat_statements`: a simple query with a **huge `calls`** count and a tiny mean time.
- ORM query logs or APM traces showing the same statement repeated in one request.
- Request latency that grows linearly with the number of items on the page.

Fixes: `JOIN`, a second batched query with `= ANY($1)`, JSON aggregation in SQL (chapter 6.18), or the ORM's eager
loading (`include` in Prisma, `with` in Drizzle, chapter 14).

---

## 12.13 Prepared statements and generic plans

🔵 **Optional** · 🟡 **Important** when a parameterized query is fast in psql but slow from the app

When a query is **prepared** (as many drivers and ORMs do for parameterized queries), PostgreSQL first plans each
execution with the actual parameter values (**custom plans**). After 5 executions, if a **generic plan** (one plan for
all values) is not estimated to be much worse, it may switch to the generic plan and stop re-planning.

```sql
CREATE INDEX orders_status_idx ON orders (status);
ANALYZE orders;
PREPARE by_status(text) AS SELECT count(*) FROM orders WHERE status = $1;

EXPLAIN (COSTS OFF) EXECUTE by_status('pending');      -- 2% of rows
```

```text
 Aggregate
   ->  Index Only Scan using orders_status_idx on orders
         Index Cond: (status = 'pending'::text)
```

```sql
EXPLAIN (COSTS OFF) EXECUTE by_status('delivered');    -- 88% of rows
```

```text
 Finalize Aggregate
   ->  Gather
         Workers Planned: 2
         ->  Partial Aggregate
               ->  Parallel Index Only Scan using orders_status_idx on orders
                     Index Cond: (status = 'delivered'::text)
```

Different values, different plans: these are custom plans (the literal value appears in `Index Cond`). Forcing the
generic plan shows what a "one size fits all" plan looks like:

```sql
SET plan_cache_mode = force_generic_plan;
EXPLAIN (COSTS OFF) EXECUTE by_status('pending');
```

```text
 Aggregate
   ->  Index Only Scan using orders_status_idx on orders
         Index Cond: (status = $1)
```

```sql
SELECT name, generic_plans, custom_plans FROM pg_prepared_statements;
```

```text
   name    | generic_plans | custom_plans
-----------+---------------+--------------
 by_status |             1 |            8
```

With skewed data, a generic plan that suits one value can be terrible for another (an index nested loop chosen for
`'pending'` and then used for `'delivered'`). Symptoms: a query that is fast when you paste it into psql with literal
values, but slow from the application, often after the first few executions. Fixes:

- `SET plan_cache_mode = force_custom_plan` for the session or the role running those queries (PostgreSQL 12+).
- Partial indexes or separate queries for the rare values.
- Check with `EXPLAIN (GENERIC_PLAN)` (PostgreSQL 16+) what the generic plan looks like.

The `pg` driver prepares statements only when you give a query a `name`; plain parameterized queries use the unnamed
statement, which is re-planned each time.

---

## 12.14 Connection pooling

🟢 **Essential**

### Why connections are expensive

Every PostgreSQL connection is an operating system **process** (chapter 1.5). Opening one involves TCP, TLS,
authentication and process start-up. Measured from Node.js:

```text
50 requests, new connection each: 760.3 ms
50 requests through the pool:     11.7 ms
pool stats: total 10 idle 10 waiting 0
```

**15 ms per new connection** vs **0.2 ms per pooled query**, on a local network without TLS. With TLS to a managed
database, opening a connection often costs 20-100 ms. **Never connect per request.**

### Connections are also limited

```text
connection 11 -> 53300 sorry, too many clients already
connection 12 -> 53300 sorry, too many clients already
open connections: 10
```

(A test server with `max_connections = 10`; the default is 100.) Each connection also uses memory (several MB, plus
`work_mem` per operation), so "just raise `max_connections` to 2,000" makes things worse: thousands of processes compete
for CPU and memory, and throughput drops.

### The application pool

`pg.Pool` keeps connections open and lends them out per query or transaction:

```ts
import { Pool } from 'pg';

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,                        // connections in this process
  idleTimeoutMillis: 30_000,      // close idle connections after 30 s
  connectionTimeoutMillis: 2_000, // fail fast if no connection is free (instead of hanging)
});
pool.on('error', (err) => console.error('idle client error', err));   // chapter 9.19
```

When all connections are busy, requests **queue**:

```text
9 queries of 200 ms through a pool of 3: 617.7 ms        (3 rounds of 3)
pool exhausted -> timeout exceeded when trying to connect
```

The second line is what users see when code **leaks** connections (a `pool.connect()` without `release()`), or when
transactions are slow: every request waits for `connectionTimeoutMillis`, then fails.

### Sizing pools

The database can only run as many queries in parallel as it has CPU cores (and disks) to serve them. A widely used
starting point for the **total** number of active connections across all application instances:

```text
connections ~= (number of CPU cores x 2) + effective number of disks
```

A 4-core database: roughly 10 active connections do useful work; more mostly wait. Then:

```text
┌───────────────────┬──────────────┬───────┬─────────────────────────┐
│ Deployment        │ Per-instance │ Total │ Comment                 │
│                   │ pool         │       │                         │
╞═══════════════════╪══════════════╪═══════╪═════════════════════════╡
│ 1 API server      │ 10           │ 10    │ Simple                  │
├───────────────────┼──────────────┼───────┼─────────────────────────┤
│ 4 API servers + 1 │ 5 each       │ 25    │ Under max_connections   │
│ worker            │              │       │ (100), with headroom    │
│                   │              │       │ for admin, migrations,  │
│                   │              │       │ monitoring              │
├───────────────────┼──────────────┼───────┼─────────────────────────┤
│ 30 containers     │ 10 each      │ 300   │ Exceeds                 │
│ (autoscaling)     │              │       │ max_connections: needs  │
│                   │              │       │ PgBouncer / a managed   │
│                   │              │       │ pooler                  │
├───────────────────┼──────────────┼───────┼─────────────────────────┤
│ Serverless        │ 1 each       │ 1,000 │ Must use a pooler (RDS  │
│ functions (1,000  │              │       │ Proxy, Supabase/Neon    │
│ concurrent)       │              │       │ pooler, PgBouncer)      │
└───────────────────┴──────────────┴───────┴─────────────────────────┘
```

Small pools are usually **faster** than big ones: they keep the database below saturation and make requests queue in
the application, where waiting is cheap.

### PgBouncer and external poolers

A pooler sits between the applications and PostgreSQL, accepting thousands of client connections and multiplexing them
onto a small number of server connections.

```mermaid
flowchart LR
    A1["API instances<br/>(pg.Pool each)"] --> PB["PgBouncer<br/>thousands of client connections"]
    A2["Serverless functions"] --> PB
    A3["Workers"] --> PB
    PB --> PG["PostgreSQL<br/>~20 server connections"]
```

```text
┌──────────────┬──────────────┬─────────────────┬────────────────────┐
│ Pool mode    │ A server     │ Works with      │ Breaks             │
│              │ connection   │                 │                    │
│              │ is assigned  │                 │                    │
│              │ for          │                 │                    │
╞══════════════╪══════════════╪═════════════════╪════════════════════╡
│ session      │ The whole    │ Everything      │ Little             │
│              │ client       │                 │ multiplexing       │
│              │ connection   │                 │ benefit            │
├──────────────┼──────────────┼─────────────────┼────────────────────┤
│ transaction  │ One          │ Normal queries  │ Session state: SET │
│ (most        │ transaction  │ and             │ (use SET LOCAL),   │
│ common)      │              │ transactions    │ session advisory   │
│              │              │                 │ locks, LISTEN,     │
│              │              │                 │ WITH HOLD cursors, │
│              │              │                 │ temp tables across │
│              │              │                 │ transactions       │
├──────────────┼──────────────┼─────────────────┼────────────────────┤
│ statement    │ One          │ Autocommit-only │ Multi-statement    │
│              │ statement    │ workloads       │ transactions       │
└──────────────┴──────────────┴─────────────────┴────────────────────┘
```

Prepared statements in transaction mode are supported from PgBouncer 1.21 (`max_prepared_statements`); older versions
required disabling them in the driver or ORM. Managed equivalents: AWS RDS Proxy, Supabase Supavisor, Neon's pooler,
Azure's built-in PgBouncer.

---

## 12.15 MVCC, bloat and VACUUM

🟢 **Essential**

### Why tables grow

An `UPDATE` writes a new row version and leaves the old one as a **dead tuple** (chapter 9.8). A test table of 100,000
rows (autovacuum disabled on purpose), updated completely three times:

```sql
CREATE TABLE counters (id int PRIMARY KEY, hits int NOT NULL, note text);
INSERT INTO counters SELECT g, 0, repeat('x', 100) FROM generate_series(1, 100000) g;
ALTER TABLE counters SET (autovacuum_enabled = false);       -- demo only
VACUUM ANALYZE counters;
SELECT pg_size_pretty(pg_relation_size('counters')) AS size_before;          -- 13 MB

UPDATE counters SET hits = hits + 1;     -- x3

SELECT n_live_tup, n_dead_tup FROM pg_stat_user_tables WHERE relname = 'counters';
SELECT pg_size_pretty(pg_relation_size('counters')) AS size_after_3_updates; -- 54 MB
```

```text
 n_live_tup | n_dead_tup
------------+------------
     200000 |     299992
```

Same 100,000 rows, **four times the size** (the live-row counter is an approximation). Every sequential scan now reads
54 MB instead of 13 MB, indexes point at dead versions too, and the cache holds garbage. This is **bloat**.

### What VACUUM does

```sql
VACUUM (VERBOSE) counters;
```

```text
INFO:  finished vacuuming "perf_lab.public.counters": index scans: 1
pages: 0 removed, 6897 remain, 6897 scanned (100.00% of total)
tuples: 8 removed, 100000 remain, 0 are dead but not yet removable
...
index scan needed: 5173 pages from table (75.00% of total) had 299969 dead item identifiers removed
```

```text
 size_after_vacuum = 54 MB            n_live_tup = 100000, n_dead_tup = 0
 (one more full UPDATE)  size = 54 MB  <- reused the free space, did not grow
 VACUUM FULL           size = 13 MB
```

```text
┌──────────────┬──────────────────┬─────────────────┬────────────────┐
│ Command      │ Effect           │ Locks           │ Use            │
╞══════════════╪══════════════════╪═════════════════╪════════════════╡
│ VACUUM       │ Marks dead       │ Allows reads    │ Routine        │
│              │ tuples' space    │ and writes      │ (autovacuum    │
│              │ reusable;        │                 │ does it)       │
│              │ updates the      │                 │                │
│              │ visibility map   │                 │                │
│              │ and free space   │                 │                │
│              │ map              │                 │                │
├──────────────┼──────────────────┼─────────────────┼────────────────┤
│ VACUUM       │ Same + refreshes │ Same            │ After bulk     │
│ ANALYZE      │ statistics       │                 │ changes        │
├──────────────┼──────────────────┼─────────────────┼────────────────┤
│ VACUUM FULL  │ Rewrites the     │ ACCESS          │ Rarely, in     │
│              │ table compactly; │ EXCLUSIVE:      │ maintenance    │
│              │ returns space to │ blocks          │ windows, after │
│              │ the OS           │ everything,     │ massive        │
│              │                  │ needs extra     │ deletes        │
│              │                  │ disk space      │                │
├──────────────┼──────────────────┼─────────────────┼────────────────┤
│ pg_repack    │ Rewrites the     │ Brief locks     │ Removing bloat │
│ (extension)  │ table online,    │                 │ on busy        │
│              │ like VACUUM FULL │                 │ production     │
│              │ without a long   │                 │ tables         │
│              │ lock             │                 │                │
└──────────────┴──────────────────┴─────────────────┴────────────────┘
```

Plain `VACUUM` does not shrink the file, but makes the space **reusable**, which is what matters: a table with steady
updates stabilizes at a size where new versions fill freed space. Bloat becomes a problem when cleanup falls behind
(12.16) or is blocked (12.17).

VACUUM also has two jobs beyond space: it keeps the **visibility map** current (needed for index-only scans, chapter
8.10) and **freezes** old rows to prevent **transaction ID wraparound** (12.17).

---

## 12.16 Autovacuum and ANALYZE

🟢 **Essential**

**Autovacuum** is a set of background workers that run `VACUUM` and `ANALYZE` on tables that need it. It is on by
default and must stay on.

### When it triggers

```sql
SELECT name, setting FROM pg_settings WHERE name LIKE 'autovacuum%' ...;
```

```text
                 name                  | setting
---------------------------------------+---------
 autovacuum_analyze_scale_factor       | 0.1
 autovacuum_max_workers                | 3
 autovacuum_naptime                    | 60
 autovacuum_vacuum_insert_scale_factor | 0.2
 autovacuum_vacuum_scale_factor        | 0.2
 autovacuum_vacuum_threshold           | 50
```

A table is vacuumed when its dead tuples exceed:

```text
autovacuum_vacuum_threshold + autovacuum_vacuum_scale_factor x live rows
          50                +           0.2               x rows
```

and analyzed when changed rows exceed `50 + 0.1 x rows`. For a 1,000-row table that is 250 dead rows, reasonable. For
a 100-million-row table it is **20 million dead rows** before autovacuum even starts, by which time the table is badly
bloated and the vacuum itself takes hours.

### Tune per table for large, busy tables

```sql
ALTER TABLE orders SET (autovacuum_vacuum_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.01);
SELECT relname, reloptions FROM pg_class WHERE relname = 'orders';
```

```text
 relname |                                 reloptions
---------+----------------------------------------------------------------------------
 orders  | {autovacuum_vacuum_scale_factor=0.02,autovacuum_analyze_scale_factor=0.01}
```

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Situation                   │ Setting                              │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Large table with steady     │ Lower autovacuum_vacuum_scale_factor │
│ updates                     │ (0.01-0.05) or set a fixed           │
│                             │ autovacuum_vacuum_threshold          │
├─────────────────────────────┼──────────────────────────────────────┤
│ Statistics drift on a large │ Lower                                │
│ table (new data in a narrow │ autovacuum_analyze_scale_factor      │
│ range, e.g. recent dates)   │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Append-only tables (logs,   │ autovacuum_vacuum_insert_scale_facto │
│ events)                     │ r (13+) handles freezing and         │
│                             │ visibility; usually fine             │
├─────────────────────────────┼──────────────────────────────────────┤
│ Autovacuum too slow on big  │ Raise autovacuum_vacuum_cost_limit / │
│ databases                   │ autovacuum_max_workers               │
│                             │ (server-level, with care)            │
├─────────────────────────────┼──────────────────────────────────────┤
│ Queue / job tables with     │ Aggressive per-table settings; keep  │
│ constant churn              │ them small (delete processed rows)   │
└─────────────────────────────┴──────────────────────────────────────┘
```

### Monitoring

```sql
SELECT relname, n_live_tup, n_dead_tup,
       round(100.0 * n_dead_tup / greatest(n_live_tup, 1), 1) AS dead_pct,
       last_autovacuum, last_autoanalyze, autovacuum_count
FROM pg_stat_user_tables
ORDER BY n_dead_tup DESC
LIMIT 5;
```

```text
   relname   | n_live_tup | n_dead_tup | dead_pct | last_autovacuum | last_autoanalyze | autovacuum_count
-------------+------------+------------+----------+-----------------+------------------+------------------
 counters    |     100000 |      99985 |    100.0 |                 |                  |                0
```

(Autovacuum is disabled on `counters`, so nothing cleans it; on a healthy system, `last_autovacuum` is recent for busy
tables.) Alert when `dead_pct` stays high, or `last_autovacuum` is old for tables that change often.

**ANALYZE matters as much as VACUUM.** After a bulk import or a migration that rewrites a column, run `ANALYZE table;`
yourself instead of waiting for autovacuum: until it runs, the planner works from old statistics (12.6).

---

## 12.17 Long transactions block cleanup

🟡 **Important**

VACUUM can only remove a dead row version if **no running transaction might still need to see it**. One long-running
transaction (a report with `REPEATABLE READ`, a forgotten `BEGIN` in psql, an app bug that never commits) holds back
cleanup for the **whole database**.

With a 40-second `REPEATABLE READ` transaction open in another session:

```sql
UPDATE counters SET hits = hits + 1;
VACUUM (VERBOSE) counters;
```

```text
tuples: 0 removed, 200000 remain, 100000 are dead but not yet removable
removable cutoff: 826, which was 1 XIDs old when operation ended
```

**100,000 dead rows that VACUUM was not allowed to remove.** The culprit is visible in `pg_stat_activity`:

```sql
SELECT pid, state, backend_xmin, now() - xact_start AS xact_age, left(query, 40) AS query
FROM pg_stat_activity
WHERE backend_xmin IS NOT NULL AND pid <> pg_backend_pid();
```

```text
 pid | state  | backend_xmin |    xact_age     |                  query
-----+--------+--------------+-----------------+------------------------------------------
 216 | active |          826 | 00:00:02.941592 | BEGIN ISOLATION LEVEL REPEATABLE READ; S
```

`backend_xmin` is the oldest transaction ID the session's snapshot needs; nothing newer than it can be cleaned. Other
things that hold back the horizon: abandoned **replication slots** and prepared (two-phase) transactions.

### Transaction ID wraparound

PostgreSQL's transaction IDs are 32-bit counters that wrap around after about 2 billion transactions. VACUUM
**freezes** old rows so they stay visible after the counter wraps. If freezing falls too far behind (typically because
something blocks vacuum for a very long time on a busy system), PostgreSQL first warns loudly, then **stops accepting
writes** to protect data. Monitor the age:

```sql
SELECT datname, age(datfrozenxid) AS xid_age FROM pg_database ORDER BY 2 DESC;
```

```text
  datname  | xid_age
-----------+---------
 postgres  |      93
 perf_lab  |      90
```

Values in the hundreds of millions deserve attention (autovacuum starts aggressive freezing at 200 million by default);
values approaching 2 billion are an emergency. With autovacuum on and no week-long transactions, you will rarely think
about it. Defences: `idle_in_transaction_session_timeout` (chapter 9.19), monitoring transaction age, and removing
unused replication slots.

---

## 12.18 Partitioning (overview)

🔵 **Optional** (until a table reaches hundreds of millions of rows)

**Partitioning** splits one logical table into several physical tables by a key, usually time:

```sql
CREATE TABLE events (
    id         bigint GENERATED ALWAYS AS IDENTITY,
    created_at timestamptz NOT NULL,
    payload    jsonb NOT NULL,
    PRIMARY KEY (id, created_at)                    -- the partition key must be part of unique keys
) PARTITION BY RANGE (created_at);

CREATE TABLE events_2026_11 PARTITION OF events FOR VALUES FROM ('2026-11-01') TO ('2026-12-01');
CREATE TABLE events_2026_12 PARTITION OF events FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');
```

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Benefit           │ Detail                                         │
╞═══════════════════╪════════════════════════════════════════════════╡
│ Partition pruning │ WHERE created_at >= '2026-12-01' only scans    │
│                   │ the relevant partitions                        │
├───────────────────┼────────────────────────────────────────────────┤
│ Cheap retention   │ DROP TABLE events_2025_01 (instant) instead of │
│                   │ DELETE of millions of rows (slow, bloat)       │
├───────────────────┼────────────────────────────────────────────────┤
│ Smaller indexes   │ Each partition is maintained separately        │
│ and vacuums       │                                                │
└───────────────────┴────────────────────────────────────────────────┘
```

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Cost                    │ Detail                                   │
╞═════════════════════════╪══════════════════════════════════════════╡
│ Queries without the     │ Scan every partition                     │
│ partition key           │                                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ Unique constraints      │ Must include the partition key           │
├─────────────────────────┼──────────────────────────────────────────┤
│ Operational work        │ Create future partitions in advance      │
│                         │ (pg_partman automates it)                │
├─────────────────────────┼──────────────────────────────────────────┤
│ Many partitions         │ Planning time grows; keep partitions     │
│                         │ reasonably large (days to months)        │
└─────────────────────────┴──────────────────────────────────────────┘
```

Per-table settings such as autovacuum thresholds cannot be set on the partitioned parent (`cannot specify storage
parameters for a partitioned table`); set them on each partition. Partitioning is not a substitute for indexes. Consider it for append-heavy tables (events, logs, metrics, audit) when
retention or size becomes a problem, typically beyond 100 GB or hundreds of millions of rows.

---

## 12.19 Troubleshooting checklist

🟢 **Essential**

```mermaid
flowchart TD
    A["Something is slow"] --> B{"One query or everything?"}
    B -- "Everything" --> C["pg_stat_activity: locks? (wait_event_type = Lock)<br/>idle in transaction?<br/>CPU / IO saturated? too many connections?"]
    B -- "One endpoint / query" --> D["pg_stat_statements or logs:<br/>which statements, how many calls?"]
    D --> E{"Many calls of a cheap query?"}
    E -- "Yes" --> F["N+1: batch or join (12.12)"]
    E -- "No" --> G["EXPLAIN (ANALYZE, BUFFERS)"]
    G --> H{"Estimates far from actual?"}
    H -- "Yes" --> I["ANALYZE; extended statistics;<br/>avoid functions on columns (12.6)"]
    H -- "No" --> J{"Large Rows Removed by Filter<br/>or Seq Scan returning few rows?"}
    J -- "Yes" --> K["Index, or rewrite so an index can be used (ch 08, 12.11)"]
    J -- "No" --> L{"Sort / Hash spilling to disk?"}
    L -- "Yes" --> M["SET LOCAL work_mem; reduce rows earlier (12.7)"]
    L -- "No" --> N["Too much work by design:<br/>summary table, caching, pagination,<br/>fewer columns (12.11)"]
```

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Symptom            │ First things to check                         │
╞════════════════════╪═══════════════════════════════════════════════╡
│ One endpoint got   │ pg_stat_statements diff; new N+1; a query     │
│ slow after a       │ plan change (EXPLAIN)                         │
│ deploy             │                                               │
├────────────────────┼───────────────────────────────────────────────┤
│ Slow only          │ auto_explain logs; locks (pg_stat_activity);  │
│ sometimes          │ generic vs custom plans (12.13); autovacuum   │
│                    │ or checkpoints at that time                   │
├────────────────────┼───────────────────────────────────────────────┤
│ Everything slow at │ Lock chains (ch 09.16); connection pool       │
│ once               │ exhaustion; CPU/IO saturation; long-running   │
│                    │ queries                                       │
├────────────────────┼───────────────────────────────────────────────┤
│ Fast in psql, slow │ Parameter types (ch 08.13), generic plans     │
│ from the app       │ (12.13), N+1, network, pool waits             │
├────────────────────┼───────────────────────────────────────────────┤
│ Table keeps        │ n_dead_tup, long transactions (12.17),        │
│ growing            │ autovacuum settings (12.16)                   │
├────────────────────┼───────────────────────────────────────────────┤
│ Index-only scans   │ VACUUM / autovacuum frequency                 │
│ with many Heap     │                                               │
│ Fetches            │                                               │
├────────────────────┼───────────────────────────────────────────────┤
│ Plans got worse    │ Stale statistics (ANALYZE), data distribution │
│ over time          │ changed, bloat                                │
├────────────────────┼───────────────────────────────────────────────┤
│ too many clients   │ Pool sizes vs max_connections; leaked         │
│ already            │ connections; add a pooler (12.14)             │
└────────────────────┴───────────────────────────────────────────────┘
```

---

## Common mistakes

```text
┌──────────────────────┬────────────────────┬────────────────────────┐
│ Mistake              │ Consequence        │ Fix                    │
╞══════════════════════╪════════════════════╪════════════════════════╡
│ Optimizing without   │ Effort spent on    │ pg_stat_statements     │
│ measuring            │ queries that do    │ first, by total time   │
│                      │ not matter         │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Testing on tiny      │ Misleading plans   │ Production-sized data, │
│ development data     │                    │ or at least realistic  │
│                      │                    │ distributions          │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Reading EXPLAIN      │ Only estimates,    │ EXPLAIN (ANALYZE,      │
│ without ANALYZE      │ which may be wrong │ BUFFERS)               │
├──────────────────────┼────────────────────┼────────────────────────┤
│ EXPLAIN ANALYZE on a │ Data really        │ BEGIN; EXPLAIN ANALYZE │
│ DELETE outside a     │ deleted            │ ...; ROLLBACK;         │
│ transaction          │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Ignoring estimate vs │ Bad join and scan  │ ANALYZE, extended      │
│ actual mismatches    │ choices            │ statistics, simpler    │
│                      │                    │ predicates             │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Raising work_mem     │ Out-of-memory      │ SET LOCAL for specific │
│ globally to huge     │ under concurrency  │ queries; per role      │
│ values               │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Default              │ Index plans        │ 1.1-2 on SSD           │
│ random_page_cost on  │ undervalued (140   │                        │
│ SSD                  │ ms vs 52 ms)       │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ enable_seqscan = off │ Hides real         │ Fix statistics,        │
│ in application code  │ problems; affects  │ indexes or cost        │
│                      │ every query        │ settings               │
├──────────────────────┼────────────────────┼────────────────────────┤
│ N+1 queries from     │ Latency dominated  │ JOIN, = ANY($1), eager │
│ loops or lazy ORM    │ by round trips     │ loading                │
│ loading              │ (108 ms vs 5 ms)   │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ New connection per   │ 15+ ms per         │ One pg.Pool per        │
│ request              │ request;           │ process                │
│                      │ connection limit   │                        │
│                      │ errors             │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Huge pools / huge    │ Contention, memory │ Small pools; PgBouncer │
│ max_connections      │ pressure, lower    │ for many clients       │
│                      │ throughput         │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Leaking pooled       │ Pool exhausted:    │ release() in finally;  │
│ clients              │ timeout exceeded   │ use pool.query for     │
│                      │ when trying to     │ single statements      │
│                      │ connect            │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Exact count(*) on    │ Slow pages         │ Estimates or cached    │
│ huge tables for UI   │                    │ counters               │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Disabling autovacuum │ Bloat, stale       │ Keep it on; tune per   │
│ to "save resources"  │ statistics,        │ table                  │
│                      │ eventual           │                        │
│                      │ wraparound         │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ VACUUM FULL on a     │ Long exclusive     │ Plain VACUUM, or       │
│ busy production      │ lock: outage       │ pg_repack              │
│ table                │                    │                        │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Long-running or idle │ Bloat across the   │ Timeouts; monitor      │
│ transactions         │ database           │ backend_xmin and xact  │
│                      │                    │ age                    │
├──────────────────────┼────────────────────┼────────────────────────┤
│ Dashboards           │ Constant heavy     │ Summary tables /       │
│ aggregating raw data │ load               │ materialized views     │
│ on every view        │                    │                        │
└──────────────────────┴────────────────────┴────────────────────────┘
```

---

## Best practices

1. **Measure first**: enable `pg_stat_statements`; rank by total time; reset before measuring a change.
2. **Explain with `EXPLAIN (ANALYZE, BUFFERS)`** on realistic data; compare estimated and actual rows.
3. **Keep statistics healthy**: autovacuum on, `ANALYZE` after bulk changes, extended statistics for correlated columns.
4. **Set cost parameters for your hardware** (`random_page_cost` on SSD, `effective_cache_size`).
5. **Use `work_mem` surgically** (`SET LOCAL`) for heavy queries; watch for spills.
6. **Index for the workload** (chapter 8), and verify with the re-measured workload.
7. **Rewrite queries that do unnecessary work**: `EXISTS`, ranges instead of functions, keyset pagination, `= ANY`.
8. **Eliminate N+1** with joins, batching or eager loading.
9. **Pre-aggregate** repeated heavy reports into summary tables or materialized views.
10. **One small pool per process**; a pooler (PgBouncer, RDS Proxy, Supabase/Neon) for many instances or serverless.
11. **Watch bloat and autovacuum**: dead tuples, last autovacuum times, per-table settings for large tables.
12. **Protect cleanup**: no long-running or idle transactions; timeouts on application roles.
13. **Log slow queries** (`log_min_duration_statement`) and their plans (`auto_explain`) in production.

---

## Key takeaways

- The planner picks the plan with the lowest **estimated** cost, computed from statistics and cost settings.
- `EXPLAIN` shows the plan; `EXPLAIN ANALYZE` runs it and shows actual times, rows and loops; `BUFFERS` shows pages
  touched (the most reliable measure of work).
- Read plans bottom-up; look for big `Rows Removed by Filter`, sequential scans returning few rows, estimate/actual
  mismatches, spills and large `loops`.
- Statistics live in `pg_stats`; correlated columns are underestimated (2,895 vs 10,000) until you `CREATE
  STATISTICS`.
- `work_mem` limits each sort and hash; beyond it they spill to disk. It is per operation, per connection.
- On SSDs, lower `random_page_cost`: the planner then chooses index plans it was wrongly avoiding.
- `pg_stat_statements` ranks normalized queries by total time, calls and I/O: start every investigation there.
- Three indexes found by measurement made the lab workload 100-800x faster.
- Rewrite unnecessary work: `EXISTS`, ranges, `LATERAL` for top-N, `= ANY`, summary tables for dashboards (0.76 ms vs
  ~50-140 ms).
- N+1 is a round-trip problem: 219 queries of 0.05 ms each took 108 ms; one join took 5 ms.
- Generic plans of prepared statements can mis-serve skewed values; `plan_cache_mode` controls it.
- Connections are processes: pool them (15 ms per new connection vs 0.2 ms pooled), keep pools small, use a pooler for
  many clients.
- Updates leave dead tuples (13 MB to 54 MB); VACUUM makes the space reusable, VACUUM FULL shrinks with an exclusive lock.
- Autovacuum's default thresholds are too lax for large tables: tune per table.
- One long transaction prevents cleanup everywhere ("dead but not yet removable"); monitor and time out idle transactions.

---

## Practical exercise

Reload [sql/12-perf-lab.sql](sql/12-perf-lab.sql) (no secondary indexes).

1. **Dashboard: revenue by category for June 2026** (non-cancelled orders). Measure the query, add an index on
   `orders.placed_at`, measure again, then try `SET random_page_cost = 1.1`. Finally, design a summary table that answers
   it in under a millisecond. Explain each result.
2. **"My orders" in a year.** This query is used by the account page:
   `SELECT id, status, placed_at FROM orders WHERE customer_id = 777 AND date_trunc('year', placed_at) = '2025-01-01' ORDER BY placed_at DESC;`
   Create the right index and rewrite the query so that both conditions are answered by it.
3. **Fix an estimate.** Show that `WHERE country = 'India' AND city = 'Pune'` is badly estimated, and fix it.
4. **Top 5 products by units sold, all time.** Would a covering index `(product_id) INCLUDE (quantity)` help? Test it, and
   propose a better approach.
5. **Remove an N+1.** Rewrite this Express handler to use one or two queries:

   ```ts
   const orders = (await pool.query('SELECT id, placed_at FROM orders WHERE customer_id = $1', [id])).rows;
   for (const o of orders) {
     o.items = (await pool.query('SELECT product_id, quantity, unit_price FROM order_items WHERE order_id = $1', [o.id])).rows;
   }
   ```

6. **Your monitoring query.** Write a `pg_stat_statements` query listing the 5 statements with the highest **mean** time
   among those called at least 50 times, with their share of total database time.
7. **Bloat check.** Write a query that lists tables with more than 10% dead tuples and at least 10,000 of them, with their
   last autovacuum time. For a 200-million-row `events` table, which autovacuum settings would you change?
8. **Pool sizing.** Your database server has 8 cores and `max_connections = 100`. You run 6 API containers, 2 workers and
   a cron service, and you plan to autoscale API containers up to 20 at peak. How do you size pools, and when do you need
   PgBouncer?

<details>
<summary><strong>Show solutions</strong></summary>

**1.**

```sql
SELECT p.category, sum(oi.quantity * oi.unit_price) AS revenue
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
JOIN products p     ON p.id = oi.product_id
WHERE o.placed_at >= '2026-06-01' AND o.placed_at < '2026-07-01' AND o.status <> 'cancelled'
GROUP BY p.category
ORDER BY revenue DESC;
```

```text
  category   |  revenue
-------------+------------
 electronics | 4467164.03
 books       | 4402074.56
 furniture   | 4382292.48
 toys        | 4357903.45
 clothing    | 4293399.59
(5 rows)
```

```text
┌────────────────────────────┬──────┬────────────────────────────────┐
│ Step                       │ Time │ Why                            │
╞════════════════════════════╪══════╪════════════════════════════════╡
│ No index                   │ 159  │ Seq scans of orders and        │
│                            │ ms   │ order_items, hash joins        │
├────────────────────────────┼──────┼────────────────────────────────┤
│ + index on orders          │ 139  │ Orders found by index, but     │
│ (placed_at)                │ ms   │ order_items still scanned      │
│                            │      │ completely (hash join)         │
├────────────────────────────┼──────┼────────────────────────────────┤
│ + random_page_cost = 1.1   │ 52   │ Planner now prefers a nested   │
│                            │ ms   │ loop using order_items_pkey    │
│                            │      │ for each June order            │
├────────────────────────────┼──────┼────────────────────────────────┤
│ Summary table              │ 0.76 │ 5,010 pre-aggregated rows      │
│ daily_category_revenue     │ ms   │ instead of 90,000 joined rows  │
└────────────────────────────┴──────┴────────────────────────────────┘
```

The index alone barely helped: finding June's orders was never the expensive part; joining their 90,000 order items
was. With default SSD-unfriendly costs, the planner judged 90,000 index lookups more expensive than one sequential scan.
The summary table (section 12.11) is refreshed by a job (or a materialized view, chapter 11.6), trading a few minutes of
staleness for a 70-200x faster dashboard.

**2.** Composite index (equality, then sort/range), and a range instead of `date_trunc`:

```sql
CREATE INDEX orders_customer_id_placed_at_idx ON orders (customer_id, placed_at DESC);

SELECT id, status, placed_at
FROM orders
WHERE customer_id = 777 AND placed_at >= '2025-01-01' AND placed_at < '2026-01-01'
ORDER BY placed_at DESC;
```

```text
 Index Scan using orders_customer_id_placed_at_idx on orders (actual rows=3 loops=1)
   Index Cond: ((customer_id = 777) AND (placed_at >= '2025-01-01 00:00:00+00'::timestamp with time zone) AND (placed_at < '2026-01-01 00:00:00+00'::timestamp with time zone))
 Execution Time: 0.030 ms
```

With the original `date_trunc` version, the same index answered only `customer_id = 777`; the year was a `Filter`
(`Rows Removed by Filter: 8`) and a separate `Sort` was needed.

**3.**

```sql
EXPLAIN (ANALYZE, TIMING OFF) SELECT count(*) FROM customers WHERE country = 'India' AND city = 'Pune';
-- Seq Scan on customers  (cost=0.00..2748.00 rows=2895 width=0) (actual rows=10000 loops=1)

CREATE STATISTICS customers_country_city (dependencies, mcv) ON country, city FROM customers;
ANALYZE customers;

EXPLAIN (ANALYZE, TIMING OFF) SELECT count(*) FROM customers WHERE country = 'India' AND city = 'Pune';
-- Seq Scan on customers  (cost=0.00..2748.00 rows=10217 width=0) (actual rows=10000 loops=1)
```

The impossible `India AND Berlin` goes from `rows=2957` to `rows=1` (actual 0).

**4.** The covering index does **not** help:

```text
 Time: 180.948 ms (before)
 After CREATE INDEX order_items_product_qty_idx ON order_items (product_id) INCLUDE (quantity):
   ->  Parallel Seq Scan on order_items (actual rows=500000 loops=3)
 Execution Time: 189.071 ms
```

An aggregate over **all** 1.5 million rows must read them all; a sequential scan is the cheapest way, and the planner
correctly ignores the index. Indexes help when they let PostgreSQL read **less**. "All-time top sellers" should come from
a maintained counter (`products.units_sold` updated by a trigger or job, chapter 11.17) or a materialized view refreshed
periodically.

**5.** Two queries, grouped in JavaScript:

```ts
const orders = (await pool.query(
  'SELECT id, placed_at FROM orders WHERE customer_id = $1 ORDER BY placed_at DESC', [id])).rows;

const items = (await pool.query(
  'SELECT order_id, product_id, quantity, unit_price FROM order_items WHERE order_id = ANY($1)',
  [orders.map((o) => o.id)])).rows;

const byOrder = new Map<string, typeof items>();
for (const it of items) {
  const list = byOrder.get(it.order_id) ?? [];
  list.push(it);
  byOrder.set(it.order_id, list);
}
for (const o of orders) o.items = byOrder.get(o.id) ?? [];
```

Or one query returning JSON (chapter 6.18):

```sql
SELECT o.id, o.placed_at,
       coalesce(jsonb_agg(jsonb_build_object('productId', oi.product_id, 'quantity', oi.quantity,
                                             'unitPrice', oi.unit_price))
                FILTER (WHERE oi.order_id IS NOT NULL), '[]') AS items
FROM orders o
LEFT JOIN order_items oi ON oi.order_id = o.id
WHERE o.customer_id = $1
GROUP BY o.id
ORDER BY o.placed_at DESC;
```

(Remember that `bigint` IDs arrive as strings, so the `Map` keys are strings on both sides.)

**6.**

```sql
SELECT calls,
       round(mean_exec_time::numeric, 2)                                   AS mean_ms,
       round(total_exec_time::numeric, 0)                                  AS total_ms,
       round((100 * total_exec_time / sum(total_exec_time) OVER ())::numeric, 1) AS pct_of_total,
       left(regexp_replace(query, '\s+', ' ', 'g'), 80)                    AS query
FROM pg_stat_statements
WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
  AND calls >= 50
ORDER BY mean_exec_time DESC
LIMIT 5;
```

The window function (chapter 7) computes each query's share before `LIMIT` cuts the list, so the percentages are of all
statements with at least 50 calls.

**7.**

```sql
SELECT relname, n_live_tup, n_dead_tup,
       round(100.0 * n_dead_tup / greatest(n_live_tup, 1), 1) AS dead_pct,
       last_autovacuum
FROM pg_stat_user_tables
WHERE n_dead_tup >= 10000
  AND n_dead_tup > 0.1 * greatest(n_live_tup, 1)
ORDER BY n_dead_tup DESC;
```

For a 200-million-row table, the default `autovacuum_vacuum_scale_factor = 0.2` waits for 40 million dead tuples. Set
per-table thresholds so it vacuums every ~1-2 million changes:

```sql
ALTER TABLE events SET (autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 1000000,
                        autovacuum_analyze_scale_factor = 0, autovacuum_analyze_threshold = 500000);
```

If `events` is append-only, also consider time-based partitioning (12.18) so old data is dropped instead of deleted;
the autovacuum settings then go on each partition, not on the parent.

**8.** Start from what the database can run in parallel: 8 cores → about 16-20 useful active connections. Keep headroom
under `max_connections = 100` for migrations, admin sessions and monitoring.

```text
┌────────────────┬────────────────┬───────────┬─────────────┐
│ Component      │ Count (normal) │ Pool each │ Connections │
╞════════════════╪════════════════╪═══════════╪═════════════╡
│ API containers │ 6              │ 5         │ 30          │
├────────────────┼────────────────┼───────────┼─────────────┤
│ Workers        │ 2              │ 5         │ 10          │
├────────────────┼────────────────┼───────────┼─────────────┤
│ Cron service   │ 1              │ 2         │ 2           │
├────────────────┼────────────────┼───────────┼─────────────┤
│ Total          │                │           │ 42 (fits)   │
└────────────────┴────────────────┴───────────┴─────────────┘
```

At peak, 20 API containers x 5 = 100 connections for the API alone: that exceeds `max_connections` and far exceeds what
8 cores can serve. Options: smaller pools per container (2-3) **and** PgBouncer (or the provider's pooler) in transaction
mode between the containers and PostgreSQL, with its server pool sized around 20-30. Then container count can scale
freely; requests wait briefly in PgBouncer instead of overloading the database. Remember transaction-mode limits:
`SET LOCAL` instead of `SET`, transaction-scoped advisory locks, no `LISTEN` through the pooler (chapter 11.20).

</details>

---

## Related files

- Previous: [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)
- Next: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Architecture, processes and MVCC: [01-PostgreSQL-Fundamentals.md § 1.5](01-PostgreSQL-Fundamentals.md#15-postgresql-architecture)
- Join algorithms: [06-Joins-and-Subqueries.md § 6.19](06-Joins-and-Subqueries.md#619-how-postgresql-executes-joins)
- Index design and why indexes are ignored: [08-Indexes.md](08-Indexes.md)
- Locks, timeouts and idle transactions: [09-Transactions.md](09-Transactions.md)
- Materialized views and counters: [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)
- pg.Pool configuration and transactions in Node.js: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Monitoring in production: [16-Backup-Security-and-Monitoring.md](16-Backup-Security-and-Monitoring.md)

**Sources**

- Using EXPLAIN — <https://www.postgresql.org/docs/17/using-explain.html>
- EXPLAIN — <https://www.postgresql.org/docs/17/sql-explain.html>
- Statistics used by the planner — <https://www.postgresql.org/docs/17/planner-stats.html>
- Extended statistics (CREATE STATISTICS) — <https://www.postgresql.org/docs/17/sql-createstatistics.html>
- Planner cost constants and resource settings — <https://www.postgresql.org/docs/17/runtime-config-query.html>, <https://www.postgresql.org/docs/17/runtime-config-resource.html>
- pg_stat_statements — <https://www.postgresql.org/docs/17/pgstatstatements.html>
- auto_explain — <https://www.postgresql.org/docs/17/auto-explain.html>
- Cumulative statistics views (pg_stat_user_tables) — <https://www.postgresql.org/docs/17/monitoring-stats.html>
- Prepared statements and plan_cache_mode — <https://www.postgresql.org/docs/17/sql-prepare.html>
- Routine vacuuming, autovacuum, wraparound — <https://www.postgresql.org/docs/17/routine-vacuuming.html>
- Table partitioning — <https://www.postgresql.org/docs/17/ddl-partitioning.html>
- PgBouncer documentation (pool modes, prepared statements) — <https://www.pgbouncer.org/config.html>
- PostgreSQL wiki, "Number of database connections" — <https://wiki.postgresql.org/wiki/Number_Of_Database_Connections>
- node-postgres pooling — <https://node-postgres.com/features/pooling>
- explain.dalibo.com — <https://explain.dalibo.com/>
