# Chapter 8 — Indexes

> **Goal of this chapter:** understand what an index is, how PostgreSQL decides whether to use one,
> and how to design the right indexes for a real application: single-column, composite, covering,
> partial and expression indexes; the specialised types (GIN for JSONB, arrays and text search,
> GiST, BRIN, hash); why perfectly good indexes are sometimes ignored; what indexes cost on every
> write; and how to find unused or duplicate ones and maintain them safely in production. Every
> number in this chapter was measured on a generated dataset of 3 million rows.
>
> **Prerequisites:** [02-SQL-Essentials.md](02-SQL-Essentials.md), [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md)
> (unique indexes, foreign keys), [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md).
> **Next:** [09-Transactions.md](09-Transactions.md)

---

## Table of contents

- [8.1 The index lab](#81-the-index-lab)
- [8.2 What an index is](#82-what-an-index-is)
- [8.3 How a B-tree index works](#83-how-a-b-tree-index-works)
- [8.4 Reading a plan just enough: scan types](#84-reading-a-plan-just-enough-scan-types)
- [8.5 Your first index: before and after](#85-your-first-index-before-and-after)
- [8.6 Creating, naming and dropping indexes](#86-creating-naming-and-dropping-indexes)
- [8.7 Selectivity: when an index is not worth using](#87-selectivity-when-an-index-is-not-worth-using)
- [8.8 Indexes for sorting, LIMIT and pagination](#88-indexes-for-sorting-limit-and-pagination)
- [8.9 Composite (multicolumn) indexes](#89-composite-multicolumn-indexes)
- [8.10 Covering indexes and index-only scans](#810-covering-indexes-and-index-only-scans)
- [8.11 Partial indexes](#811-partial-indexes)
- [8.12 Expression indexes](#812-expression-indexes)
- [8.13 Why PostgreSQL ignores your index](#813-why-postgresql-ignores-your-index)
- [8.14 Index types: B-tree, Hash, GIN, GiST, SP-GiST, BRIN](#814-index-types-b-tree-hash-gin-gist-sp-gist-brin)
- [8.15 Text search: LIKE, ILIKE, trigrams and full-text](#815-text-search-like-ilike-trigrams-and-full-text)
- [8.16 Indexing JSONB and arrays](#816-indexing-jsonb-and-arrays)
- [8.17 BRIN for large append-only tables](#817-brin-for-large-append-only-tables)
- [8.18 The cost of indexes](#818-the-cost-of-indexes)
- [8.19 Finding unused, duplicate and invalid indexes](#819-finding-unused-duplicate-and-invalid-indexes)
- [8.20 Index maintenance in production](#820-index-maintenance-in-production)
- [8.21 An indexing strategy for application developers](#821-an-indexing-strategy-for-application-developers)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 8.1 The index lab

🟢 **Essential**

Indexes make no visible difference on a 10-row table, so this chapter uses a generated dataset:
[sql/08-index-lab.sql](sql/08-index-lab.sql). It takes 15-60 seconds to load and uses about 500 MB.

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/08-index-lab.sql      # load / reset
docker exec -it pg-learn psql -U dev -d index_lab
```

```text
┌─────────────┬───────────┬──────┬───────────────────────────────────┐
│ Table       │ Rows      │ Size │ Notes                             │
╞═════════════╪═══════════╪══════╪═══════════════════════════════════╡
│ users       │ 100,000   │ 11   │ 10% of emails have capitals; 95%  │
│             │           │ MB   │ active; 5% soft-deleted           │
├─────────────┼───────────┼──────┼───────────────────────────────────┤
│ orders      │ 1,000,000 │ 94   │ 85% delivered, 7% shipped, 5%     │
│             │           │ MB   │ cancelled, 3% pending; created in │
│             │           │      │ id order                          │
├─────────────┼───────────┼──────┼───────────────────────────────────┤
│ products    │ 50,000    │ 10   │ attributes jsonb (color,          │
│             │           │ MB   │ warranty_years, wireless); tags   │
│             │           │      │ text[]                            │
├─────────────┼───────────┼──────┼───────────────────────────────────┤
│ page_views  │ 2,000,000 │ 166  │ Append-only log in time order     │
│             │           │ MB   │                                   │
└─────────────┴───────────┴──────┴───────────────────────────────────┘
```

The tables are created with **only their primary keys**. The chapter adds indexes one by one, so you
can reproduce every before/after comparison. Reload the script to start from scratch.

### How timings are measured

Plans in this chapter come from:

```sql
EXPLAIN (ANALYZE, TIMING OFF, COSTS OFF) SELECT ...;
```

- `ANALYZE` really runs the query and reports actual row counts and the total `Execution Time`.
- `TIMING OFF` skips per-node timing. Measuring the time of every row can add a lot of overhead (on
  the test machine, a 75 ms query reported over 1 second with timing on), while `Execution Time`
  stays accurate.
- `COSTS OFF` hides the planner's cost estimates to keep plans short.

Chapter 12 explains `EXPLAIN` completely. **Your timings will differ** from these (hardware, cache
state); focus on the ratios and the plan shapes. In psql, a convenient shortcut:

```sql
\set E 'EXPLAIN (ANALYZE, TIMING OFF, COSTS OFF)'
:E SELECT id FROM orders WHERE user_id = 4242;
```

---

## 8.2 What an index is

🟢 **Essential**

An **index** is a separate data structure that maps **values** of one or more columns to the
**locations** of the rows that contain them, kept in an order that makes finding them fast.

The classic analogy is the index at the back of a book. To find every page that mentions "MVCC",
you can read all 800 pages (a **sequential scan**), or look up "MVCC" in the alphabetical index and
go straight to pages 212 and 487 (an **index scan**).

```mermaid
flowchart LR
    Q["WHERE user_id = 4242"] --> I["Index on orders(user_id)<br/>sorted values -> row locations"]
    I -- "4242 -> pages 1903, 5120, 7741 ..." --> T["Table (heap)<br/>read only those pages"]
    Q -. "without an index" .-> S["Read all 9,000+ pages<br/>check every row"]
```

Key facts:

```text
┌─────────────────────────────────────┬──────────────────────────────┐
│ Fact                                │ Consequence                  │
╞═════════════════════════════════════╪══════════════════════════════╡
│ An index is a separate structure on │ It takes space (often 10-50% │
│ disk                                │ of the table per index)      │
├─────────────────────────────────────┼──────────────────────────────┤
│ PostgreSQL keeps every index up to  │ More indexes = slower writes │
│ date on every INSERT, UPDATE and    │                              │
│ DELETE                              │                              │
├─────────────────────────────────────┼──────────────────────────────┤
│ The planner decides whether to use  │ Creating an index does not   │
│ an index, per query                 │ guarantee it is used (8.7,   │
│                                     │ 8.13)                        │
├─────────────────────────────────────┼──────────────────────────────┤
│ Indexes never change query results  │ Only speed; you can add and  │
│                                     │ drop them freely             │
├─────────────────────────────────────┼──────────────────────────────┤
│ Primary keys and UNIQUE constraints │ Foreign keys do NOT (ch      │
│ create indexes automatically        │ 05.8)                        │
└─────────────────────────────────────┴──────────────────────────────┘
```

🍃 **MongoDB comparison:** the concepts are almost identical. `db.orders.createIndex({ user_id: 1,
created_at: -1 })` corresponds to `CREATE INDEX ON orders (user_id, created_at DESC)`, compound index
ordering rules (ESR: equality, sort, range) apply in the same way, and `explain("executionStats")`
plays the role of `EXPLAIN ANALYZE`. PostgreSQL adds several index **types** MongoDB does not have
(GIN, GiST, BRIN), plus partial and expression indexes with more flexibility.

---

## 8.3 How a B-tree index works

🟢 **Essential** (concept) · 🔵 **Optional** (details)

The default index type is the **B-tree** (balanced tree). It keeps values **sorted** in a shallow
tree of 8 kB pages:

```mermaid
flowchart TD
    R["Root page<br/>... 30000 | 60000 ..."]
    R --> B1["Branch page<br/>... 4000 | 8000 ..."]
    R --> B2["Branch page<br/>... 34000 | 38000 ..."]
    R --> B3["Branch page<br/>..."]
    B1 --> L1["Leaf page<br/>4240 -> (1903,7)<br/>4242 -> (5120,3)<br/>4242 -> (7741,12)<br/>4243 -> (210,5)"]
    B1 --> L2["Leaf page<br/>..."]
    L1 <--> L2
```

- **Leaf pages** contain every indexed value with a pointer to the row (a page number and position in
  the table, called a TID).
- **Branch and root pages** guide the search: "values below 8000 are in this subtree".
- Leaf pages are linked to their neighbours, so after finding the first match PostgreSQL can **walk
  sideways** through a range in order.

Because each page holds hundreds of entries, the tree is very shallow: a million-row index has only
3 levels. Finding any value takes about **3-4 page reads** instead of reading the whole table.

What a B-tree supports:

```text
┌─────────────────┬──────────────────────────┬───────────────────────┐
│ Operation       │ Example                  │ Supported             │
╞═════════════════╪══════════════════════════╪═══════════════════════╡
│ Equality        │ user_id = 4242           │ Yes                   │
├─────────────────┼──────────────────────────┼───────────────────────┤
│ Range           │ created_at >=            │ Yes                   │
│                 │ '2026-10-01' AND         │                       │
│                 │ created_at <             │                       │
│                 │ '2026-10-08'             │                       │
├─────────────────┼──────────────────────────┼───────────────────────┤
│ Sorting         │ ORDER BY created_at DESC │ Yes (read in index    │
│                 │ LIMIT 10                 │ order, forwards or    │
│                 │                          │ backwards)            │
├─────────────────┼──────────────────────────┼───────────────────────┤
│ IN / = ANY      │ status IN ('pending',    │ Yes                   │
│                 │ 'shipped')               │                       │
├─────────────────┼──────────────────────────┼───────────────────────┤
│ Prefix LIKE     │ name LIKE 'Wire%'        │ Only with the right   │
│                 │                          │ operator class or C   │
│                 │                          │ collation (8.15)      │
├─────────────────┼──────────────────────────┼───────────────────────┤
│ IS NULL / IS    │ deleted_at IS NULL       │ Yes                   │
│ NOT NULL        │                          │                       │
├─────────────────┼──────────────────────────┼───────────────────────┤
│ Substring /     │ name LIKE '%board'       │ No (use trigram GIN,  │
│ suffix search   │                          │ 8.15)                 │
├─────────────────┼──────────────────────────┼───────────────────────┤
│ Containment     │ tags @> ARRAY['sale'],   │ No (use GIN, 8.16)    │
│                 │ jsonb @> ...             │                       │
└─────────────────┴──────────────────────────┴───────────────────────┘
```

---

## 8.4 Reading a plan just enough: scan types

🟢 **Essential**

When you run `EXPLAIN`, the bottom lines show **how** each table is read. These are the scan types
you will see:

```text
┌─────────────────┬────────────────────────────┬─────────────────────┐
│ Plan node       │ What PostgreSQL does       │ Typical when        │
╞═════════════════╪════════════════════════════╪═════════════════════╡
│ Seq Scan        │ Reads every page of the    │ No usable index,    │
│                 │ table and checks every row │ small table, or     │
│                 │                            │ most rows match     │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ Parallel Seq    │ Several worker processes   │ Large table, no     │
│ Scan (under     │ split a sequential scan    │ usable index        │
│ Gather)         │                            │                     │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ Index Scan      │ Walks the index, then      │ Few matching rows,  │
│                 │ fetches each matching row  │ or ordered output   │
│                 │ from the table             │ needed              │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ Index Scan      │ Same, reading the index in │ ORDER BY ... DESC   │
│ Backward        │ reverse order              │ on an ascending     │
│                 │                            │ index               │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ Index Only Scan │ Answers from the index     │ All needed columns  │
│                 │ alone, without visiting    │ are in the index    │
│                 │ the table                  │ (8.10)              │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ Bitmap Index    │ Collects all matching row  │ A moderate number   │
│ Scan + Bitmap   │ locations first, sorts     │ of matching rows;   │
│ Heap Scan       │ them by page, then reads   │ combining several   │
│                 │ each page once             │ indexes             │
├─────────────────┼────────────────────────────┼─────────────────────┤
│ BitmapAnd /     │ Combines bitmaps from      │ WHERE a = ... AND b │
│ BitmapOr        │ several indexes            │ = ...; WHERE a =    │
│                 │                            │ ... OR b = ...      │
└─────────────────┴────────────────────────────┴─────────────────────┘
```

Two lines to watch:

- `Rows Removed by Filter: 333329` means rows were read and then thrown away: a sign of a missing or
  unused index.
- `Index Cond:` lists conditions answered **by the index**; `Filter:` lists conditions checked
  **afterwards** on each row.

---

## 8.5 Your first index: before and after

🟢 **Essential**

"Show the orders of user 4242", the query behind every "My orders" page. Without an index:

```sql
EXPLAIN (ANALYZE, COSTS OFF) SELECT id, total FROM orders WHERE user_id = 4242;
```

```text
                                  QUERY PLAN
------------------------------------------------------------------------------
 Gather (actual time=12.441..50.071 rows=13 loops=1)
   Workers Planned: 2
   Workers Launched: 2
   ->  Parallel Seq Scan on orders (actual time=5.968..39.944 rows=4 loops=3)
         Filter: (user_id = 4242)
         Rows Removed by Filter: 333329
 Planning Time: 0.417 ms
 Execution Time: 50.209 ms
(8 rows)
```

PostgreSQL started 2 extra worker processes, and the 3 processes together read **all 1,000,000 rows**
to find 13. (`loops=3` means the node ran in 3 processes; `rows=4` is the average per process.)

Now create the index (this is the foreign key column, which PostgreSQL does **not** index
automatically):

```sql
\timing on
CREATE INDEX orders_user_id_idx ON orders (user_id);
```

```text
CREATE INDEX
Time: 665.195 ms
```

```sql
EXPLAIN (ANALYZE, COSTS OFF) SELECT id, total FROM orders WHERE user_id = 4242;
```

```text
                                        QUERY PLAN
------------------------------------------------------------------------------------------
 Bitmap Heap Scan on orders (actual time=0.084..0.274 rows=13 loops=1)
   Recheck Cond: (user_id = 4242)
   Heap Blocks: exact=13
   ->  Bitmap Index Scan on orders_user_id_idx (actual time=0.058..0.060 rows=13 loops=1)
         Index Cond: (user_id = 4242)
 Planning Time: 0.357 ms
 Execution Time: 0.334 ms
(7 rows)
```

```text
┌─────────────────────┬──────────────────────┬───────────────────────┐
│                     │ Without index        │ With index            │
╞═════════════════════╪══════════════════════╪═══════════════════════╡
│ Plan                │ Parallel Seq Scan, 3 │ Bitmap Index Scan +   │
│                     │ processes            │ Bitmap Heap Scan      │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Rows examined       │ 1,000,000            │ 13                    │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Table pages read    │ All (about 9,000)    │ 13                    │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Time (plain query,  │ about 50 ms          │ about 0.35 ms         │
│ \timing)            │                      │                       │
├─────────────────────┼──────────────────────┼───────────────────────┤
│ Speed-up            │                      │ about 150x            │
└─────────────────────┴──────────────────────┴───────────────────────┘
```

The index cost 9 MB of disk and 0.7 s to build:

```sql
SELECT pg_size_pretty(pg_relation_size('orders'))             AS table_size,
       pg_size_pretty(pg_relation_size('orders_user_id_idx')) AS index_size;
```

```text
 table_size | index_size
------------+------------
 72 MB      | 9088 kB
(1 row)
```

And the gap **grows with the table**: the sequential scan gets slower with every new order; the
index lookup stays at a few page reads. At 100 million orders, that is the difference between a
5-second page and a 1-millisecond one.

---

## 8.6 Creating, naming and dropping indexes

🟢 **Essential**

### Syntax

```sql
CREATE [ UNIQUE ] INDEX [ CONCURRENTLY ] [ IF NOT EXISTS ] index_name
    ON table_name [ USING method ]                     -- btree (default), gin, gist, brin, hash
    ( column_or_expression [ ASC | DESC ] [ NULLS { FIRST | LAST } ] [, ...] )
    [ INCLUDE ( column [, ...] ) ]                     -- covering columns (8.10)
    [ WHERE predicate ];                               -- partial index (8.11)

DROP INDEX [ CONCURRENTLY ] [ IF EXISTS ] index_name;
```

### Naming convention

If you omit the name, PostgreSQL generates one (`orders_user_id_idx`). Choose names explicitly so that
migrations, monitoring and `EXPLAIN` output are readable:

```text
┌──────────────┬────────────────────────┬────────────────────────────┐
│ Kind         │ Pattern                │ Example                    │
╞══════════════╪════════════════════════╪════════════════════════════╡
│ Regular      │ table_columns_idx      │ orders_user_id_created_at_ │
│              │                        │ idx                        │
├──────────────┼────────────────────────┼────────────────────────────┤
│ Unique       │ table_columns_key      │ users_email_key            │
├──────────────┼────────────────────────┼────────────────────────────┤
│ Partial      │ table_columns_conditio │ orders_created_at_pending_ │
│              │ n_idx                  │ idx                        │
├──────────────┼────────────────────────┼────────────────────────────┤
│ Expression   │ table_expression_idx   │ users_lower_email_idx      │
├──────────────┼────────────────────────┼────────────────────────────┤
│ GIN / GiST / │ add the type           │ products_tags_gin_idx,     │
│ BRIN         │                        │ page_views_viewed_at_brin  │
└──────────────┴────────────────────────┴────────────────────────────┘
```

### CONCURRENTLY: building indexes without blocking writes

A normal `CREATE INDEX` **blocks all INSERT, UPDATE and DELETE** on the table until it finishes
(reads continue). On a large production table that can mean minutes of failed or queued writes.

`CREATE INDEX CONCURRENTLY` builds the index while writes continue:

```sql
CREATE INDEX CONCURRENTLY orders_user_id_idx ON orders (user_id);
```

```text
┌──────────────────┬──────────────────────────┬──────────────────────┐
│                  │ CREATE INDEX             │ CREATE INDEX         │
│                  │                          │ CONCURRENTLY         │
╞══════════════════╪══════════════════════════╪══════════════════════╡
│ Blocks writes    │ Yes, for the whole build │ No (only brief waits │
│                  │                          │ at start and end)    │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Speed            │ Faster                   │ Slower (two passes   │
│                  │                          │ over the table)      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Inside a         │ Allowed                  │ Not allowed          │
│ transaction      │                          │                      │
│ block            │                          │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ If it fails      │ Rolled back, nothing     │ Leaves an INVALID    │
│                  │ left behind              │ index that must be   │
│                  │                          │ dropped              │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Use in           │ Development, empty or    │ Production tables    │
│                  │ small tables,            │ with traffic         │
│                  │ maintenance windows      │                      │
└──────────────────┴──────────────────────────┴──────────────────────┘
```

When a concurrent build fails (for example a unique index on duplicated data), the half-built index
remains, marked **INVALID**:

```sql
CREATE UNIQUE INDEX CONCURRENTLY users_country_key ON users (country);
```

```text
ERROR:  could not create unique index "users_country_key"
DETAIL:  Key (country)=(USA) is duplicated.
```

```sql
\d users
```

```text
Indexes:
    "users_pkey" PRIMARY KEY, btree (id)
    "users_country_key" UNIQUE, btree (country) INVALID
    ...
```

An invalid index is **not used for queries but is still maintained on every write**: pure cost. Drop
it (`DROP INDEX CONCURRENTLY users_country_key;`) and retry. Section 8.19 shows how to find them.

Many migration tools run each migration inside a transaction, where `CONCURRENTLY` is not allowed;
chapter 14 shows how to handle this in Prisma, Drizzle and node-pg-migrate.

---

## 8.7 Selectivity: when an index is not worth using

🟢 **Essential**

**Selectivity** is the fraction of rows a condition matches. Indexes help when it is **small**.

An index scan is not free: for each match it reads index pages **and** then jumps to a table page,
often a different one each time (random I/O). A sequential scan reads pages in order (cheap, and can
use several CPUs). Past a certain fraction of the table, typically somewhere between 5% and 20%
depending on the data layout, reading everything is faster.

The planner decides using **statistics** it keeps about each column (gathered by `ANALYZE`):

```sql
SELECT n_distinct, most_common_vals, most_common_freqs
FROM pg_stats WHERE tablename = 'orders' AND attname = 'status';
```

```text
 n_distinct |           most_common_vals            |             most_common_freqs
------------+---------------------------------------+-------------------------------------------
          4 | {delivered,shipped,cancelled,pending} | {0.85193336,0.07,0.048033334,0.030033333}
(1 row)
```

PostgreSQL knows that 85% of orders are delivered and 3% are pending. With an index on `status`, it
reads full rows of the 3% through the index, but never the 85%:

```text
┌────────────────────────┬─────────────┬──────────────────────┬──────┐
│ Query (with an index   │ Fraction of │ Plan                 │ Time │
│ on users.status)       │ rows        │                      │      │
╞════════════════════════╪═════════════╪══════════════════════╪══════╡
│ SELECT * FROM users    │ 1%          │ Index Scan using     │ 0.9  │
│ WHERE status =         │             │ users_status_idx     │ ms   │
│ 'banned'               │             │                      │      │
├────────────────────────┼─────────────┼──────────────────────┼──────┤
│ SELECT * FROM users    │ 95%         │ Seq Scan             │ 24   │
│ WHERE status =         │             │                      │ ms   │
│ 'active'               │             │                      │      │
└────────────────────────┴─────────────┴──────────────────────┴──────┘
```

```text
 Seq Scan on users (actual rows=94937 loops=1)
   Filter: (status = 'active'::text)
   Rows Removed by Filter: 5063
```

This is **correct behaviour**, not a bug. If PostgreSQL ignores your index for a condition that
matches most of the table, it is making the right call.

> 🔵 One exception: for `count(*)` (or any query needing only indexed columns), an **index-only scan**
> (8.10) can beat a sequential scan even for large fractions, because the index is much smaller than
> the table. That is why `SELECT count(*) FROM users WHERE status = 'active'` used the index in our lab.

### Design consequences

- Indexes on **low-cardinality** columns (status, boolean flags, country) are rarely useful on their
  own. Instead, use them as the **second** column of a composite index (8.9), or create a **partial
  index** for the rare values (8.11).
- Selectivity depends on the **value**: `status = 'pending'` is selective, `status = 'delivered'` is
  not. The same index can be used for one and ignored for the other.
- Keep statistics fresh (`ANALYZE`, usually automatic through autovacuum; section 8.13).

---

## 8.8 Indexes for sorting, LIMIT and pagination

🟢 **Essential** — the most common reason a web page is slow even when it shows only 20 rows.

"The 10 most recent orders" without an index on `created_at`:

```sql
EXPLAIN (ANALYZE, COSTS OFF) SELECT id, total FROM orders ORDER BY created_at DESC LIMIT 10;
```

```text
                                           QUERY PLAN
------------------------------------------------------------------------------------------------
 Limit (actual time=1293.780..1297.052 rows=10 loops=1)
   ->  Gather Merge (actual time=1293.774..1297.004 rows=10 loops=1)
         Workers Planned: 2
         Workers Launched: 2
         ->  Sort (actual time=1288.897..1288.912 rows=7 loops=3)
               Sort Key: created_at DESC
               Sort Method: top-N heapsort  Memory: 26kB
               ...
               ->  Parallel Seq Scan on orders (actual time=0.051..644.092 rows=333333 loops=3)
 Execution Time: 1297.106 ms
```

To return 10 rows, PostgreSQL read and sorted all 1,000,000. (This plan used per-node timing, which
inflates the numbers; measured with `\timing`, the plain query took about 130 ms, still a million
rows of work.) With an index:

```sql
CREATE INDEX orders_created_at_idx ON orders (created_at);
EXPLAIN (ANALYZE, COSTS OFF) SELECT id, total FROM orders ORDER BY created_at DESC LIMIT 10;
```

```text
                                                 QUERY PLAN
------------------------------------------------------------------------------------------------------------
 Limit (actual time=0.033..0.085 rows=10 loops=1)
   ->  Index Scan Backward using orders_created_at_idx on orders (actual time=0.028..0.047 rows=10 loops=1)
 Planning Time: 0.189 ms
 Execution Time: 0.119 ms
(4 rows)
```

The index is already sorted, so PostgreSQL reads the **last** 10 entries (`Index Scan Backward`) and
stops. A B-tree can be read in either direction, so an ascending index serves `ORDER BY ... DESC` too.

The same index serves range filters:

```sql
:E SELECT count(*), sum(total) FROM orders
   WHERE created_at >= '2026-10-01' AND created_at < '2026-10-08';
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Index Scan using orders_created_at_idx on orders (actual rows=6796 loops=1)
         Index Cond: ((created_at >= '2026-10-01 00:00:00+00'::timestamp with time zone) AND ...)
```

### OFFSET pagination vs keyset pagination

Chapter 2.8 introduced keyset pagination. Here is why it matters, with an index on
`(created_at DESC, id DESC)`:

```sql
:E SELECT id, created_at FROM orders ORDER BY created_at DESC, id DESC LIMIT 20 OFFSET 500000;
```

```text
 Limit (actual rows=20 loops=1)
   ->  Index Only Scan using orders_created_id_idx on orders (actual rows=500020 loops=1)
         Heap Fetches: 214
 Execution Time: 82.644 ms
```

```sql
:E SELECT id, created_at FROM orders
   WHERE (created_at, id) < ('2025-06-01', 600000)
   ORDER BY created_at DESC, id DESC LIMIT 20;
```

```text
 Limit (actual rows=20 loops=1)
   ->  Index Only Scan using orders_created_id_idx on orders (actual rows=20 loops=1)
         Index Cond: (ROW(created_at, id) < ROW('2025-06-01 00:00:00+00'::timestamp with time zone, 600000))
         Heap Fetches: 0
 Execution Time: 0.066 ms
```

Even **with** an index, `OFFSET 500000` reads 500,020 index entries to throw away 500,000. Keyset
pagination jumps straight to the cursor and reads 20. 1,250x faster at this depth, and the gap grows
with every page.

---

## 8.9 Composite (multicolumn) indexes

🟢 **Essential** — most real application indexes have two or more columns.

A **composite index** sorts by the first column, then by the second **within each value of the
first**, and so on, exactly like a phone book sorted by last name, then first name.

```text
 Index on orders (user_id, created_at):

 user_id | created_at
---------+---------------------
    4241 | 2024-03-02 10:14
    4241 | 2025-11-30 08:01
    4242 | 2024-01-19 16:22     <- all of user 4242's orders are together,
    4242 | 2024-07-05 09:40        already sorted by date
    4242 | 2026-09-14 21:03
    4243 | 2024-02-11 12:00
```

### The query to optimize

"User 4242's five most recent delivered orders":

```sql
SELECT id, status, total, created_at
FROM orders
WHERE user_id = 4242 AND status = 'delivered'
ORDER BY created_at DESC
LIMIT 5;
```

With no secondary indexes: a parallel sequential scan, **52 ms**. Now compare two composite indexes
with the **same columns in different orders**:

**Index A: `(created_at, user_id)`** (wrong order):

```text
 Limit (actual rows=5 loops=1)
   ->  Index Scan Backward using orders_created_user_idx on orders (actual rows=5 loops=1)
         Index Cond: (user_id = 4242)
         Filter: (status = 'delivered'::text)
         Rows Removed by Filter: 2
 Execution Time: 44.000 ms
```

**Index B: `(user_id, created_at)`** (right order):

```text
 Limit (actual rows=5 loops=1)
   ->  Index Scan Backward using orders_user_created_idx on orders (actual rows=5 loops=1)
         Index Cond: (user_id = 4242)
         Filter: (status = 'delivered'::text)
         Rows Removed by Filter: 2
 Execution Time: 0.064 ms
```

The plans look almost identical, but A took **44 ms** and B **0.06 ms**: 700x. With A, user 4242's
entries are scattered across the whole index (sorted by date first), so PostgreSQL walks the entire
index backwards checking `user_id` on every entry. With B, the entries for user 4242 are contiguous
and already in date order.

### The leftmost-prefix rule

A composite index can be used efficiently for conditions on a **leading prefix** of its columns:

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Query condition                    │ Index (user_id, created_at)   │
│                                    │ usable?                       │
╞════════════════════════════════════╪═══════════════════════════════╡
│ user_id = 4242                     │ Yes (first column)            │
├────────────────────────────────────┼───────────────────────────────┤
│ user_id = 4242 AND created_at >=   │ Yes (both columns)            │
│ '2025-01-01'                       │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ user_id = 4242 ORDER BY created_at │ Yes, and no sort needed       │
│ DESC                               │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ user_id IN (1, 2, 3)               │ Yes                           │
├────────────────────────────────────┼───────────────────────────────┤
│ created_at >= '2026-10-01' (second │ Not efficiently (PostgreSQL   │
│ column only)                       │ 17: Seq Scan)                 │
├────────────────────────────────────┼───────────────────────────────┤
│ ORDER BY created_at (without       │ No                            │
│ user_id)                           │                               │
└────────────────────────────────────┴───────────────────────────────┘
```

Verified: with only `(user_id, created_at)` available, a filter on `created_at` alone fell back to a
parallel sequential scan (49 ms), while `user_id = 4242` alone used an index-only scan (0.05 ms).

> **PostgreSQL 18: skip scan.** PostgreSQL 18 can use a B-tree for conditions on a later column when
> the leading column has **few distinct values**, by "skipping" through each value of the first
> column. On an index `(region, user_id)` with 4 regions, `WHERE user_id = 4242` ran as an
> `Index Only Scan` with `Index Searches: 6`. It helps, but it does not replace designing the column
> order for your queries, and it is ineffective when the leading column has many distinct values.

### Choosing the column order

Rule of thumb (the same "ESR" rule MongoDB documents):

1. **Equality** columns first (`user_id = $1`, `tenant_id = $1`, `status = 'pending'`).
2. Then the **Sort** column (`ORDER BY created_at`).
3. Then **Range** columns (`created_at >= ...`, `price < ...`).

Within the equality columns, put the one used by **the most queries** first: an index
`(organization_id, project_id, status)` serves queries filtering on organization only, on
organization + project, and on all three.

### Sort direction and mixed orders

A B-tree can be read forwards or backwards, so `(user_id, created_at)` serves both
`ORDER BY user_id, created_at` and `ORDER BY user_id DESC, created_at DESC`. A **mixed** order
(`ORDER BY user_id ASC, created_at DESC`) is not a straight read of that index. PostgreSQL 13+ can
still use it with an **incremental sort** (sorting only within each `user_id`):

```text
 Limit (actual rows=5 loops=1)
   ->  Incremental Sort (actual rows=5 loops=1)
         Sort Key: user_id, created_at DESC
         Presorted Key: user_id
         ->  Index Scan using orders_user_created_idx on orders (actual rows=7 loops=1)
               Index Cond: ((user_id >= 100) AND (user_id <= 110))
```

If such a query is frequent, create the index in exactly that order:
`CREATE INDEX ... ON orders (user_id, created_at DESC);`.

### One composite index can replace several single-column ones

`(user_id, created_at)` makes a separate index on `(user_id)` **redundant** (8.19 shows how to detect
this). It does not replace an index on `(created_at)` alone.

---

## 8.10 Covering indexes and index-only scans

🟡 **Important**

A normal index scan finds matches in the index and then visits the **table** to get the other
columns. If **all** columns the query needs are in the index, PostgreSQL can skip the table entirely:
an **Index Only Scan**.

```sql
:E SELECT created_at, total FROM orders WHERE user_id = 4242;
```

With `(user_id, created_at)`, `total` is missing from the index, so the table is visited:

```text
 Bitmap Heap Scan on orders (actual rows=13 loops=1)
   Recheck Cond: (user_id = 4242)
   Heap Blocks: exact=13
   ->  Bitmap Index Scan on orders_user_created_idx (actual rows=13 loops=1)
         Index Cond: (user_id = 4242)
```

`INCLUDE` adds columns to the index leaf pages **without** making them part of the sort key:

```sql
CREATE INDEX orders_user_created_incl_idx ON orders (user_id, created_at) INCLUDE (total);
:E SELECT created_at, total FROM orders WHERE user_id = 4242;
```

```text
 Index Only Scan using orders_user_created_incl_idx on orders (actual rows=13 loops=1)
   Index Cond: (user_id = 4242)
   Heap Fetches: 0
```

`Heap Fetches: 0` means the table was never touched.

### The visibility map: why "Heap Fetches" is not always 0

Because of MVCC (chapter 1.5), the index does not know whether a row version is visible to your
transaction. PostgreSQL checks the **visibility map**, a per-page flag saying "every row on this page is
visible to everyone". Pages modified since the last `VACUUM` lose that flag, and must be checked in the
table:

```sql
UPDATE orders SET total = total WHERE user_id = 4242;
:E SELECT created_at, total FROM orders WHERE user_id = 4242;
```

```text
 Index Only Scan using orders_user_created_incl_idx on orders (actual rows=13 loops=1)
   Index Cond: (user_id = 4242)
   Heap Fetches: 26
```

```sql
VACUUM orders;
:E SELECT created_at, total FROM orders WHERE user_id = 4242;
```

```text
   Heap Fetches: 0
```

So index-only scans work best on tables that are **mostly read**, or vacuumed often. Autovacuum
(chapter 12) normally keeps this under control.

### Costs

```text
            index             | size
------------------------------+-------
 orders_pkey                  | 21 MB
 orders_user_created_idx      | 30 MB
 orders_user_created_incl_idx | 39 MB
```

The extra column made the index 30% larger, and every update of `total` now also writes to the index.
Use `INCLUDE` for a few **hot, read-heavy** queries (a list endpoint called thousands of times per
minute), not as a default. Also note that `INCLUDE` columns cannot be used for filtering or sorting
via the index, only returned.

---

## 8.11 Partial indexes

🟡 **Important** — small, fast, and underused.

A **partial index** indexes only the rows that satisfy a `WHERE` condition. It is perfect when queries
focus on a small, well-defined subset: pending orders, active users, unprocessed jobs.

"The 20 oldest pending orders" (an admin work queue), first with a plain index on `status`:

```text
 Limit (actual rows=20 loops=1)
   ->  Sort (actual rows=20 loops=1)
         Sort Key: created_at
         Sort Method: top-N heapsort  Memory: 26kB
         ->  Bitmap Heap Scan on orders (actual rows=30238 loops=1)
               Recheck Cond: (status = 'pending'::text)
               Heap Blocks: exact=8892
               ->  Bitmap Index Scan on orders_status_idx (actual rows=30238 loops=1)
                     Index Cond: (status = 'pending'::text)
 Execution Time: 78.568 ms
```

It found all 30,238 pending orders, read 8,892 table pages, and sorted them to keep 20. A partial index
on `created_at` for pending orders only:

```sql
CREATE INDEX orders_pending_idx ON orders (created_at) WHERE status = 'pending';
:E SELECT id, user_id FROM orders WHERE status = 'pending' ORDER BY created_at LIMIT 20;
```

```text
 Limit (actual rows=20 loops=1)
   ->  Index Scan using orders_pending_idx on orders (actual rows=20 loops=1)
 Execution Time: 0.120 ms
```

```text
          index          |  size
-------------------------+---------
 orders_status_idx       | 6896 kB
 orders_pending_idx      | 680 kB
```

**650x faster and 10x smaller.** And it costs nothing for the 97% of orders that are not pending: their
inserts and updates never touch this index.

### The query must imply the index condition

The planner uses a partial index only when it can **prove** the query's `WHERE` implies the index's
`WHERE`. `status = 'shipped'` does not match `WHERE status = 'pending'`, so that query cannot use it.
Write the condition in the same form in queries as in the index (`status = 'pending'`, not
`status IN ('pending')` or a parameter whose value the planner cannot see at planning time).

> ⚠️ **Parameterized queries:** with `WHERE status = $1`, a generic plan cannot know `$1` is
> `'pending'`, so it may not use the partial index. Write the constant in the query text
> (`WHERE status = 'pending' AND created_at < $1`) for queries meant to use a partial index.

### Common partial indexes

```sql
-- Active, non-deleted users, newest first
CREATE INDEX users_active_created_idx ON users (created_at)
    WHERE status = 'active' AND deleted_at IS NULL;

-- Rare statuses only (56 kB here instead of 696 kB for all statuses)
CREATE INDEX users_rare_status_idx ON users (status) WHERE status <> 'active';

-- A job queue: only unprocessed jobs
CREATE INDEX jobs_pending_idx ON jobs (run_at) WHERE completed_at IS NULL;

-- Uniqueness among active rows only (chapter 5.6)
CREATE UNIQUE INDEX users_email_active_key ON users (lower(email)) WHERE deleted_at IS NULL;
```

---

## 8.12 Expression indexes

🟢 **Essential**

An index on a **column** cannot be used for a condition on a **function of that column**:

```sql
CREATE INDEX users_email_idx ON users (email);
:E SELECT id FROM users WHERE lower(email) = 'user500@example.com';
```

```text
 Seq Scan on users (actual rows=1 loops=1)
   Filter: (lower(email) = 'user500@example.com'::text)
   Rows Removed by Filter: 99999
 Execution Time: 58.723 ms
```

The index stores `'User500@Example.com'`, not `'user500@example.com'`. An **expression index** stores
the computed value:

```sql
CREATE INDEX users_email_lower_idx ON users (lower(email));
:E SELECT id FROM users WHERE lower(email) = 'user500@example.com';
```

```text
 Bitmap Heap Scan on users (actual rows=1 loops=1)
   Recheck Cond: (lower(email) = 'user500@example.com'::text)
   ->  Bitmap Index Scan on users_email_lower_idx (actual rows=1 loops=1)
         Index Cond: (lower(email) = 'user500@example.com'::text)
 Execution Time: 0.080 ms
```

### The expression must match exactly

```sql
:E SELECT id FROM users WHERE lower(trim(email)) = 'user500@example.com';
```

```text
 Seq Scan on users (actual rows=1 loops=1)
   Filter: (lower(TRIM(BOTH FROM email)) = 'user500@example.com'::text)
   Rows Removed by Filter: 99999
```

`lower(trim(email))` is a different expression from `lower(email)`, so the index is useless. Decide on
one normalization, use it in the index and in every query, ideally in a single helper function in your
data layer. (Or better: normalize on write and store the lowercase value, chapter 5.)

### Rules

- Only **immutable** functions can be indexed (same input, same output forever). `lower()` is;
  `now()` is not. A `timestamptz` cast to `date` depends on the session time zone, so
  `CREATE INDEX ON orders ((created_at::date))` is rejected with `functions in index expression must be
  marked IMMUTABLE`; use a range on `created_at` instead (8.13).
- Note the double parentheses for expressions: `ON users ((attributes->>'color'))`; a function call
  like `lower(email)` does not need them.
- Expression indexes get their own statistics after `ANALYZE`, which can improve estimates for queries
  using that expression.

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Query pattern                 │ Expression index                   │
╞═══════════════════════════════╪════════════════════════════════════╡
│ WHERE lower(email) =          │ (lower(email))                     │
│ lower($1)                     │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ WHERE (attributes->>'color')  │ ((attributes->>'color'))           │
│ = $1                          │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ WHERE first_name || ' ' ||    │ Better: trigram index on the       │
│ last_name ILIKE ...           │ expression (8.15)                  │
├───────────────────────────────┼────────────────────────────────────┤
│ WHERE date_trunc('month',     │ ((date_trunc('month', created_at   │
│ created_at AT TIME ZONE       │ AT TIME ZONE 'UTC'))) works, but a │
│ 'UTC') = ...                  │ range on created_at is usually     │
│                               │ better                             │
└───────────────────────────────┴────────────────────────────────────┘
```

---

## 8.13 Why PostgreSQL ignores your index

🟢 **Essential** — the questions you will ask most often. Each case below was measured on the lab.

### 1. A function or cast is applied to the indexed column

```sql
-- With orders_created_at_idx on (created_at):
:E SELECT count(*) FROM orders WHERE created_at::date = '2026-10-01';               -- Seq Scan, 73 ms
:E SELECT count(*) FROM orders WHERE date_trunc('day', created_at) = '2026-10-01';  -- Seq Scan, 108 ms
:E SELECT count(*) FROM orders WHERE created_at >= '2026-10-01' AND created_at < '2026-10-02';
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Index Only Scan using orders_created_at_idx on orders (actual rows=971 loops=1)
         Index Cond: ((created_at >= '2026-10-01 00:00:00+00'::timestamp with time zone) AND ...)
         Heap Fetches: 0
 Execution Time: 0.431 ms
```

**Rewrite conditions so the column stands alone** on one side: `created_at >= $start AND
created_at < $end` instead of `date(created_at) = $day`; `price > 100 / 1.18` instead of
`price * 1.18 > 100`; `extract(year from created_at) = 2025` becomes a one-year range.

### 2. Type mismatch on the column side

```sql
:E SELECT id FROM orders WHERE user_id = '4242';         -- index used: the literal becomes bigint
:E SELECT id FROM orders WHERE user_id::text = '4242';   -- Seq Scan, 73 ms
:E SELECT id FROM orders WHERE user_id = 4242.0;         -- Seq Scan, 78 ms
```

```text
   ->  Parallel Seq Scan on orders (actual rows=4 loops=3)
         Filter: ((user_id)::numeric = 4242.0)
```

`4242.0` is a `numeric` literal, so PostgreSQL converts the **column** to numeric for the comparison,
and the bigint index no longer applies. In Node.js this happens when IDs arrive as floats or when a
parameter is cast to the wrong type (`$1::numeric`). Make parameter types match column types, and join
columns of identical types (chapter 6.19).

### 3. The condition is not on a leading column of the index

`WHERE created_at >= ...` with only an index on `(user_id, created_at)`: section 8.9.

### 4. Leading wildcards and case-insensitive matching

`name LIKE '%board'` and `name ILIKE 'wire%'` cannot use a plain B-tree (section 8.15).

### 5. The query returns a large fraction of the table

Section 8.7: a sequential scan is genuinely faster.

### 6. The table is tiny

```sql
CREATE TABLE countries (code char(2) PRIMARY KEY, name text NOT NULL);
INSERT INTO countries VALUES ('IN','India'),('US','USA'),('DE','Germany'),('UK','UK'),('BR','Brazil');
ANALYZE countries;
:E SELECT name FROM countries WHERE code = 'IN';
```

```text
 Seq Scan on countries (actual rows=1 loops=1)
   Filter: (code = 'IN'::bpchar)
   Rows Removed by Filter: 4
 Execution Time: 0.018 ms
```

The whole table fits in one page; reading it is cheaper than reading an index **and** the table. Do
not test index usage on development databases with 10 rows, and do not worry about it either.

### 7. Statistics are stale

The planner estimates row counts from statistics. Immediately after a bulk load, before `ANALYZE` has
run, estimates can be far off:

```sql
CREATE TABLE stale (id int, flag text);
CREATE INDEX stale_flag_idx ON stale (flag);
INSERT INTO stale SELECT g, CASE WHEN g <= 10 THEN 'rare' ELSE 'common' END
FROM generate_series(1, 200000) g;

EXPLAIN SELECT * FROM stale WHERE flag = 'rare';
```

```text
 Bitmap Heap Scan on stale  (cost=9.62..1018.50 rows=687 width=36)
```

```sql
ANALYZE stale;
EXPLAIN SELECT * FROM stale WHERE flag = 'rare';
```

```text
 Index Scan using stale_flag_idx on stale  (cost=0.29..8.43 rows=7 width=10)
```

Before `ANALYZE`, PostgreSQL guessed 687 matching rows; after, it estimated 7 (actual: 10) and chose a
better plan. Autovacuum runs `ANALYZE` automatically after enough changes, but **after large imports or
migrations, run `ANALYZE` yourself**. With very skewed data, statistics can be refined
(`ALTER TABLE ... ALTER COLUMN ... SET STATISTICS 1000`, chapter 12).

### 8. OR across different columns (usually fine)

```sql
:E SELECT count(*) FROM orders WHERE user_id = 4242 OR created_at >= '2026-10-26';
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Bitmap Heap Scan on orders (actual rows=1074 loops=1)
         Recheck Cond: ((user_id = 4242) OR (created_at >= '2026-10-26 00:00:00+00'::timestamp with time zone))
         ->  BitmapOr (actual rows=0 loops=1)
               ->  Bitmap Index Scan on orders_user_created_idx (actual rows=26 loops=1)
                     Index Cond: (user_id = 4242)
               ->  Bitmap Index Scan on orders_created_at_idx (actual rows=1061 loops=1)
                     Index Cond: (created_at >= '2026-10-26 00:00:00+00'::timestamp with time zone)
 Execution Time: 0.419 ms
```

PostgreSQL combines two indexes with `BitmapOr`. It works only if **every** branch of the `OR` has a
usable index; one unindexed branch forces a sequential scan.

```text
┌────────────────────────┬────────────────────────┬──────────────────┐
│ Symptom in EXPLAIN     │ Likely cause           │ Fix              │
╞════════════════════════╪════════════════════════╪══════════════════╡
│ Seq Scan + Filter on a │ Function or cast on    │ Rewrite as a     │
│ function of the column │ the column             │ range, or an     │
│                        │                        │ expression index │
├────────────────────────┼────────────────────────┼──────────────────┤
│ Filter:                │ Type mismatch          │ Match parameter  │
│ ((col)::numeric = ...) │                        │ and column types │
│ or (col)::text         │                        │                  │
├────────────────────────┼────────────────────────┼──────────────────┤
│ Seq Scan although an   │ Leading-column rule    │ Index with the   │
│ index has the column   │                        │ filtered column  │
│ second                 │                        │ first            │
├────────────────────────┼────────────────────────┼──────────────────┤
│ Seq Scan on LIKE '%x%' │ B-tree cannot do       │ Trigram GIN      │
│ / ILIKE                │ substring or           │ index            │
│                        │ case-insensitive       │                  │
├────────────────────────┼────────────────────────┼──────────────────┤
│ Seq Scan returning     │ Low selectivity        │ Correct; or      │
│ many rows              │                        │ partial index    │
│                        │                        │ for the rare     │
│                        │                        │ values           │
├────────────────────────┼────────────────────────┼──────────────────┤
│ Estimated rows wildly  │ Stale or insufficient  │ ANALYZE; raise   │
│ different from actual  │ statistics             │ statistics       │
│                        │                        │ target           │
├────────────────────────┼────────────────────────┼──────────────────┤
│ Seq Scan on a tiny     │ Cheaper than any index │ Nothing to fix   │
│ table                  │                        │                  │
└────────────────────────┴────────────────────────┴──────────────────┘
```

---

## 8.14 Index types: B-tree, Hash, GIN, GiST, SP-GiST, BRIN

🟡 **Important**

```text
┌──────────────┬─────────────────┬─────────────────┬─────────────────┐
│ Type         │ Structure       │ Supports        │ Use for         │
╞══════════════╪═════════════════╪═════════════════╪═════════════════╡
│ B-tree       │ Sorted balanced │ =, <, <=, >,    │ Almost          │
│ (default)    │ tree            │ >=, BETWEEN,    │ everything:     │
│              │                 │ IN, IS NULL,    │ IDs, foreign    │
│              │                 │ ORDER BY,       │ keys, dates,    │
│              │                 │ prefix LIKE     │ numbers, short  │
│              │                 │ (with the right │ text            │
│              │                 │ opclass)        │                 │
├──────────────┼─────────────────┼─────────────────┼─────────────────┤
│ Hash         │ Hash table      │ = only          │ Rarely better   │
│              │                 │                 │ than B-tree: no │
│              │                 │                 │ ranges, no      │
│              │                 │                 │ sorting, cannot │
│              │                 │                 │ be unique       │
├──────────────┼─────────────────┼─────────────────┼─────────────────┤
│ GIN          │ One entry per   │ @>, <@, &&, ?,  │ jsonb, arrays,  │
│ (Generalized │ element,        │ full-text @@,   │ full-text       │
│ Inverted     │ pointing to all │ trigram         │ search,         │
│ Index)       │ rows containing │ LIKE/ILIKE      │ substring       │
│              │ it              │                 │ search          │
├──────────────┼─────────────────┼─────────────────┼─────────────────┤
│ GiST         │ Balanced tree   │ Overlap &&,     │ Ranges, EXCLUDE │
│ (Generalized │ of bounding     │ containment, ne │ constraints,    │
│ Search Tree) │ regions         │ arest-neighbour │ PostGIS, neares │
│              │                 │ ORDER BY <->,   │ t-neighbour     │
│              │                 │ ranges,         │                 │
│              │                 │ geometry        │                 │
├──────────────┼─────────────────┼─────────────────┼─────────────────┤
│ SP-GiST      │ Space-partition │ Similar to GiST │ IP ranges, phon │
│              │ ed tree         │ for             │ e-number-like   │
│              │                 │ non-overlapping │ prefixes,       │
│              │                 │ data            │ quadtrees       │
├──────────────┼─────────────────┼─────────────────┼─────────────────┤
│ BRIN (Block  │ Min/max summary │ Range queries   │ Huge            │
│ Range INdex) │ per range of    │ on naturally    │ append-only     │
│              │ table pages     │ ordered data    │ tables: logs,   │
│              │                 │                 │ events, time    │
│              │                 │                 │ series          │
└──────────────┴─────────────────┴─────────────────┴─────────────────┘
```

```mermaid
flowchart TD
    A{"What does the query do?"} --> B["=, <, >, ranges, ORDER BY"]
    A --> C["Contains / has key / overlaps<br/>jsonb @>, array @>, &&"]
    A --> D["Text: substring, fuzzy, ILIKE '%x%'"]
    A --> E["Text: words / relevance<br/>(full-text search)"]
    A --> F["Ranges overlap, geometry,<br/>nearest neighbour, EXCLUDE"]
    A --> G["Time range on a huge<br/>append-only table"]
    B --> BT["B-tree"]
    C --> GIN1["GIN"]
    D --> TRGM["GIN with pg_trgm<br/>(gin_trgm_ops)"]
    E --> GIN2["GIN on tsvector"]
    F --> GIST["GiST"]
    G --> BRIN["BRIN (or B-tree)"]
```

### Hash indexes

Hash indexes have been crash-safe since PostgreSQL 10, but they support only `=`, cannot be unique,
cannot serve `ORDER BY`, and are often not smaller. On the lab, a hash index on `users.email` was
4112 kB versus 3992 kB for the B-tree. Use B-tree unless you have measured a benefit for very long
values compared only by equality.

### GiST

You already used GiST for the room-booking exclusion constraint (chapter 3.17). It also powers range
queries (`during && tstzrange(...)`), `pg_trgm` similarity ordering (`ORDER BY name <-> 'query'`),
and PostGIS (`ST_DWithin`, nearest-neighbour searches for "stores near me").

The next three sections cover the types application developers use most after B-tree: GIN for text,
GIN for JSONB and arrays, and BRIN.

---

## 8.15 Text search: LIKE, ILIKE, trigrams and full-text

🟡 **Important** — every app has a search box.

### Prefix search (LIKE 'abc%')

With the database's default collation (`en_US.utf8` in the Docker image), a normal B-tree index cannot
be used for `LIKE`, because the collation's sort order does not match byte-by-byte prefixes:

```sql
CREATE INDEX products_name_idx ON products (name);
:E SELECT id FROM products WHERE name LIKE 'Wireless Keyboard 1%';
```

```text
 Seq Scan on products (actual rows=138 loops=1)
   Filter: (name ~~ 'Wireless Keyboard 1%'::text)
   Rows Removed by Filter: 49862
 Execution Time: 9.463 ms
```

(`~~` is PostgreSQL's internal name for `LIKE`.) An index with the `text_pattern_ops` **operator class**
compares character by character:

```sql
CREATE INDEX products_name_pattern_idx ON products (name text_pattern_ops);
:E SELECT id FROM products WHERE name LIKE 'Wireless Keyboard 1%';
```

```text
 Index Scan using products_name_pattern_idx on products (actual rows=138 loops=1)
   Index Cond: ((name ~>=~ 'Wireless Keyboard 1'::text) AND (name ~<~ 'Wireless Keyboard 2'::text))
   Filter: (name ~~ 'Wireless Keyboard 1%'::text)
 Execution Time: 0.231 ms
```

PostgreSQL turned the prefix into a range (`>= 'Wireless Keyboard 1'` and `< 'Wireless Keyboard 2'`).
A `text_pattern_ops` index does not support normal `<` / `ORDER BY` in the collation's order, so you may
need both indexes. (Databases created with the `C` collation do not need `text_pattern_ops`.)

### Substring and case-insensitive search: pg_trgm

`LIKE '%Keyboard 12%'` (leading wildcard) and `ILIKE` cannot use any B-tree:

```text
 Seq Scan on products (actual rows=120 loops=1)
   Filter: (name ~~ '%Keyboard 12%'::text)
   Rows Removed by Filter: 49880
```

The **`pg_trgm`** extension (included with PostgreSQL) splits text into **trigrams**, sequences of 3
characters (`"key"`, `"eyb"`, `"ybo"`...), and a GIN index on them can answer substring and
case-insensitive searches:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX products_name_trgm_idx ON products USING gin (name gin_trgm_ops);

:E SELECT id, name FROM products WHERE name ILIKE '%keyboard 123%';
```

```text
 Bitmap Heap Scan on products (actual rows=8 loops=1)
   Recheck Cond: (name ~~* '%keyboard 123%'::text)
   Heap Blocks: exact=2
   ->  Bitmap Index Scan on products_name_trgm_idx (actual rows=8 loops=1)
         Index Cond: (name ~~* '%keyboard 123%'::text)
 Execution Time: 0.449 ms
```

Trigrams also give **fuzzy matching** for typos, with `%` (similarity above a threshold) and
`similarity()`:

```sql
SELECT name, round(similarity(name, 'wirless keybord')::numeric, 2) AS sim
FROM products
WHERE name % 'wirless keybord'
ORDER BY sim DESC, name
LIMIT 3;
```

```text
         name          | sim
-----------------------+------
 Wireless Keyboard 80  | 0.48
 Wireless Keyboard 160 | 0.46
 Wireless Keyboard 240 | 0.46
(3 rows)
```

Notes: search terms shorter than 3 characters cannot use trigrams effectively; trigram indexes are
relatively large (2 MB here for 50,000 short names) and slow down writes to that column.

### Full-text search: words, stemming and ranking

Trigrams match **characters**. **Full-text search** matches **words**, understands language
(`keyboards` matches `keyboard`, stop words like `the` are ignored), and can rank results by relevance.

```sql
ALTER TABLE products
    ADD COLUMN search tsvector
    GENERATED ALWAYS AS (to_tsvector('english', name)) STORED;     -- kept up to date automatically

CREATE INDEX products_search_idx ON products USING gin (search);

:E SELECT count(*) FROM products WHERE search @@ to_tsquery('english', 'wireless & keyboards');
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Bitmap Heap Scan on products (actual rows=625 loops=1)
         Recheck Cond: (search @@ '''wireless'' & ''keyboard'''::tsquery)
         ->  Bitmap Index Scan on products_search_idx (actual rows=625 loops=1)
               Index Cond: (search @@ '''wireless'' & ''keyboard'''::tsquery)
 Execution Time: 1.363 ms
```

`'keyboards'` was stemmed to `'keyboard'`. For user input, `websearch_to_tsquery('english', 'wireless
keyboards')` accepts Google-style syntax (quotes, `-exclude`, `or`) safely.

```text
┌─────────────────────┬────────────────────────┬─────────────────────┐
│ Need                │ Tool                   │ Index               │
╞═════════════════════╪════════════════════════╪═════════════════════╡
│ Starts with ...     │ LIKE 'abc%'            │ B-tree with         │
│                     │                        │ text_pattern_ops    │
│                     │                        │ (or C collation)    │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Contains ..., any   │ ILIKE '%abc%'          │ GIN (col            │
│ case                │                        │ gin_trgm_ops)       │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Typo-tolerant /     │ % and similarity(),    │ GIN or GiST with    │
│ "did you mean"      │ <->                    │ pg_trgm             │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Words, stemming,    │ tsvector @@ tsquery,   │ GIN on a tsvector   │
│ relevance ranking   │ ts_rank                │ (generated column)  │
├─────────────────────┼────────────────────────┼─────────────────────┤
│ Faceted search,     │ A search engine        │ -                   │
│ synonyms,           │ (Elasticsearch,        │                     │
│ multi-language at   │ OpenSearch,            │                     │
│ scale               │ Meilisearch,           │                     │
│                     │ Typesense)             │                     │
└─────────────────────┴────────────────────────┴─────────────────────┘
```

For most applications, `pg_trgm` plus full-text search covers search needs without running another
system.

---

## 8.16 Indexing JSONB and arrays

🟡 **Important** (JSONB in depth: chapter 10)

### JSONB containment with GIN

```sql
:E SELECT count(*) FROM products WHERE attributes @> '{"color": "red", "wireless": true}';
-- without an index: Seq Scan, 17.5 ms

CREATE INDEX products_attributes_idx ON products USING gin (attributes jsonb_path_ops);
:E SELECT count(*) FROM products WHERE attributes @> '{"color": "red", "wireless": true}';
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Bitmap Heap Scan on products (actual rows=4041 loops=1)
         Recheck Cond: (attributes @> '{"color": "red", "wireless": true}'::jsonb)
         Heap Blocks: exact=1111
         ->  Bitmap Index Scan on products_attributes_idx (actual rows=4041 loops=1)
               Index Cond: (attributes @> '{"color": "red", "wireless": true}'::jsonb)
 Execution Time: 4.786 ms
```

```text
┌──────────────────┬──────────────────────────┬──────────────────────┐
│ GIN operator     │ Supports                 │ Size                 │
│ class            │                          │                      │
╞══════════════════╪══════════════════════════╪══════════════════════╡
│ jsonb_ops        │ @>, ?, ?|, ?& (key       │ Larger               │
│ (default)        │ exists), @?, @@          │                      │
│                  │ (jsonpath)               │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ jsonb_path_ops   │ @>, @?, @@ only          │ Smaller and faster   │
│                  │                          │ for containment      │
└──────────────────┴──────────────────────────┴──────────────────────┘
```

### ⚠️ A GIN index does not help ->> comparisons

```sql
:E SELECT count(*) FROM products WHERE attributes->>'color' = 'red';
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Seq Scan on products (actual rows=10143 loops=1)
         Filter: ((attributes ->> 'color'::text) = 'red'::text)
```

The GIN index understands `@>`, not `->> ... =`. Either rewrite the query as containment
(`attributes @> '{"color": "red"}'`) or add a **B-tree expression index** for that key, which also
supports ranges and sorting:

```sql
CREATE INDEX products_color_idx ON products ((attributes->>'color'));
-- now: Bitmap Index Scan on products_color_idx, 4.6 ms
```

**Rule:** if you filter on a JSONB key often, consider promoting it to a real column (chapter 10).

### Arrays

```sql
CREATE INDEX products_tags_idx ON products USING gin (tags);

:E SELECT count(*) FROM products WHERE tags @> ARRAY['sale'];      -- Bitmap Index Scan, 4.9 ms
:E SELECT count(*) FROM products WHERE 'sale' = ANY(tags);         -- Seq Scan, 14 ms
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Seq Scan on products (actual rows=9877 loops=1)
         Filter: ('sale'::text = ANY (tags))
```

The two queries return the same rows, but **only the operator form (`@>`, `&&`, `<@`) can use a GIN
index**. Write array filters with operators.

### Combining indexes

Separate indexes on different columns can be combined:

```text
         ->  BitmapAnd (actual rows=0 loops=1)
               ->  Bitmap Index Scan on products_attributes_idx (actual rows=16856 loops=1)
                     Index Cond: (attributes @> '{"warranty_years": 3}'::jsonb)
               ->  Bitmap Index Scan on products_tags_idx (actual rows=19934 loops=1)
                     Index Cond: (tags @> '{new}'::text[])
```

### GIN and writes

GIN indexes are expensive to update (one row can produce many index entries). PostgreSQL buffers new
entries in a **pending list** (`fastupdate`, on by default) and merges them later, which keeps inserts
fast but can make some queries slower until the list is merged by vacuum. For write-heavy tables, keep
GIN indexes to the columns you actually search.

---

## 8.17 BRIN for large append-only tables

🟡 **Important**

A **BRIN** (Block Range INdex) stores only the **minimum and maximum** value for each range of table
pages (128 pages by default). If the table is physically ordered by that column (logs, events, IoT
readings, append-only history, all inserted in time order), each page range covers a narrow time window,
and BRIN can skip almost the whole table.

"Page views on 1 March" (12,343 of 2,000,000 rows):

```text
┌──────────────────────────┬───────┬──────────┬──────────────────────┐
│ Index on page_views      │ Size  │ Build    │ Query time           │
│ (viewed_at)              │       │ time     │                      │
╞══════════════════════════╪═══════╪══════════╪══════════════════════╡
│ None                     │ -     │ -        │ 114 ms (parallel seq │
│                          │       │          │ scan)                │
├──────────────────────────┼───────┼──────────┼──────────────────────┤
│ B-tree                   │ 43 MB │ 1.1 s    │ 2.1 ms (index-only   │
│                          │       │          │ scan)                │
├──────────────────────────┼───────┼──────────┼──────────────────────┤
│ BRIN                     │ 24 kB │ 0.25 s   │ 6.7 ms (bitmap heap  │
│                          │       │          │ scan)                │
└──────────────────────────┴───────┴──────────┴──────────────────────┘
```

```text
 Aggregate (actual rows=1 loops=1)
   ->  Bitmap Heap Scan on page_views (actual rows=12343 loops=1)
         Recheck Cond: ((viewed_at >= '2026-03-01 00:00:00+00'::timestamp with time zone) AND ...)
         Rows Removed by Index Recheck: 20210
         Heap Blocks: lossy=256
         ->  Bitmap Index Scan on page_views_viewed_at_brin (actual rows=2560 loops=1)
```

The BRIN index is **1,800 times smaller** than the B-tree and almost as fast for this query. `lossy=256`
means BRIN pointed at 256 candidate pages, and PostgreSQL rechecked the rows on them (removing 20,210
that were just outside the range).

### When BRIN works: physical correlation

BRIN only helps when values are **correlated with physical order**. PostgreSQL measures this:

```sql
SELECT attname, correlation FROM pg_stats
WHERE tablename = 'page_views' AND attname IN ('viewed_at', 'user_id');
```

```text
  attname  | correlation
-----------+--------------
 user_id   | -0.004322695
 viewed_at |            1
(2 rows)
```

`viewed_at` has a perfect correlation of 1 (rows were inserted in time order). `user_id` is random
(about 0): a BRIN index on it would be useless, because every page range contains users from 1 to 100,000.

```text
┌───────────────────────────────────────┬────────────────────────────┐
│ Use BRIN when                         │ Use B-tree when            │
╞═══════════════════════════════════════╪════════════════════════════╡
│ The table is huge (tens of millions   │ Any size                   │
│ of rows or more)                      │                            │
├───────────────────────────────────────┼────────────────────────────┤
│ Rows are inserted in the order of the │ Order is random or rows    │
│ column (time) and rarely updated      │ are updated often          │
├───────────────────────────────────────┼────────────────────────────┤
│ Queries ask for ranges (a day, a      │ Queries look up single     │
│ week)                                 │ rows or need sorted output │
├───────────────────────────────────────┼────────────────────────────┤
│ Index size and write overhead matter  │ Fast point lookups matter  │
└───────────────────────────────────────┴────────────────────────────┘
```

---

## 8.18 The cost of indexes

🟢 **Essential** — indexes speed up reads by slowing down writes.

### Write amplification

Every `INSERT` must add an entry to **every** index on the table. Inserting the same 300,000 rows into
two copies of `orders`:

```text
┌──────────┬────────────────┬──────────────────┬──────────┬──────────┐
│ Table    │ Indexes        │ Insert 300,000   │ Table    │ Index    │
│          │                │ rows             │ size     │ size     │
╞══════════╪════════════════╪══════════════════╪══════════╪══════════╡
│ bench_0  │ none           │ 0.59 s           │ 22 MB    │ 0        │
├──────────┼────────────────┼──────────────────┼──────────┼──────────┤
│ bench_5  │ 5 B-tree       │ 5.74 s           │ 22 MB    │ 33 MB    │
│          │ indexes        │                  │          │          │
└──────────┴────────────────┴──────────────────┴──────────┴──────────┘
```

**Ten times slower**, and the indexes are larger than the table. Each extra index also adds WAL
(write-ahead log) volume, which slows replication and backups (chapter 15).

### Updates and HOT

An `UPDATE` in PostgreSQL writes a **new row version** (MVCC, chapter 1.5). Normally every index must
get an entry pointing to the new version. The exception is a **HOT** (Heap-Only Tuple) update: if
**no indexed column changed** and there is **free space on the same page**, PostgreSQL skips the index
updates entirely.

```sql
SELECT n_tup_upd, n_tup_hot_upd FROM pg_stat_user_tables WHERE relname = 'orders';
```

After updating `total` (not indexed) on 1,000 rows and `created_at` (indexed) on another 1,000, only
23 of the 2,013 updates were HOT: the freshly loaded table's pages were completely full, so the new
versions had to go to other pages. Lessons:

- **Every indexed column you update** prevents HOT updates. Do not index columns that change constantly
  (`last_seen_at`, counters) unless you query them.
- For heavily updated tables, a lower **fillfactor** leaves room on each page for HOT updates:
  `ALTER TABLE orders SET (fillfactor = 90);` (applies to newly written pages; existing data needs a
  rewrite).
- A high `n_tup_hot_upd / n_tup_upd` ratio is a sign of a healthy, update-friendly table.

### Other costs

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Cost            │ Detail                                           │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Disk and memory │ Indexes compete with table data for              │
│                 │ shared_buffers; unused indexes evict useful      │
│                 │ pages                                            │
├─────────────────┼──────────────────────────────────────────────────┤
│ Planning time   │ The planner considers every index for every      │
│                 │ query                                            │
├─────────────────┼──────────────────────────────────────────────────┤
│ Vacuum time     │ VACUUM must clean dead entries from every index  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Backups and     │ Indexes are rebuilt on restore of logical dumps  │
│ restores        │ (pg_dump), slowing recovery                      │
├─────────────────┼──────────────────────────────────────────────────┤
│ Migrations      │ Each index on a large table is minutes of CREATE │
│                 │ INDEX CONCURRENTLY                               │
└─────────────────┴──────────────────────────────────────────────────┘
```

**Conclusion:** index what your queries need, measure, and remove what is not used.

---

## 8.19 Finding unused, duplicate and invalid indexes

🟡 **Important**

### Unused indexes

`pg_stat_user_indexes` counts how many times each index has been scanned since statistics were last
reset:

```sql
SELECT relname AS table, indexrelname AS index, idx_scan,
       pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
ORDER BY idx_scan, pg_relation_size(indexrelid) DESC;
```

```text
 table  |          index           | idx_scan |  size
--------+--------------------------+----------+---------
 orders | orders_pending_idx       |        0 | 680 kB
 orders | orders_pkey              |        0 | 21 MB
 users  | users_active_created_idx |        0 | 1992 kB
 users  | users_email_idx          |        0 | 3992 kB
 ...
 orders | orders_created_at_idx    |        1 | 21 MB
 orders | orders_user_created_idx  |        1 | 30 MB
```

Before dropping an index with `idx_scan = 0`:

- Check **how long** statistics have been collecting (`SELECT stats_reset FROM pg_stat_database WHERE
  datname = current_database();`). A monthly report query needs a month of data to show up.
- Check **every** server: replicas have their own counters, and read-only queries often run there.
- **Never drop** indexes that enforce constraints (primary keys, unique), even with 0 scans: they
  protect your data, as `orders_pkey` does here.
- Drop with `DROP INDEX CONCURRENTLY` and keep the definition (`pg_get_indexdef(indexrelid)`) so you can
  recreate it quickly.

### Duplicate and redundant indexes

An index whose columns are a **leading prefix** of another index is redundant (unless it is unique, or
partial, or the other index is much larger and the smaller one is hot):

```sql
SELECT a.indexrelid::regclass AS redundant_index, b.indexrelid::regclass AS covered_by
FROM pg_index a
JOIN pg_index b ON a.indrelid = b.indrelid AND a.indexrelid <> b.indexrelid
WHERE (b.indkey::text || ' ') LIKE (a.indkey::text || ' %')       -- a's columns prefix b's columns
  AND a.indpred IS NULL AND b.indpred IS NULL                       -- ignore partial indexes
  AND a.indexprs IS NULL AND b.indexprs IS NULL                     -- ignore expression indexes
  AND NOT a.indisunique;
```

```text
  redundant_index   |       covered_by
--------------------+-------------------------
 orders_user_id_idx | orders_user_created_idx
(1 row)
```

This happens constantly in real projects: an ORM creates an index on a foreign key, and later someone
adds a composite index starting with the same column. (The query is a heuristic; check index types and
operator classes before dropping.)

### Invalid indexes

Left behind by failed `CREATE INDEX CONCURRENTLY` (8.6):

```sql
SELECT indexrelid::regclass AS index, indrelid::regclass AS table
FROM pg_index WHERE NOT indisvalid;
```

Drop and recreate them.

### Listing all indexes with their definitions

```sql
SELECT indexrelid::regclass AS index, pg_get_indexdef(indexrelid) AS definition
FROM pg_index WHERE indrelid = 'products'::regclass ORDER BY 1;
```

```text
           index           |                                            definition
---------------------------+---------------------------------------------------------------------------------------------------
 products_pkey             | CREATE UNIQUE INDEX products_pkey ON public.products USING btree (id)
 products_name_idx         | CREATE INDEX products_name_idx ON public.products USING btree (name)
 products_name_pattern_idx | CREATE INDEX products_name_pattern_idx ON public.products USING btree (name text_pattern_ops)
 products_name_trgm_idx    | CREATE INDEX products_name_trgm_idx ON public.products USING gin (name gin_trgm_ops)
 products_attributes_idx   | CREATE INDEX products_attributes_idx ON public.products USING gin (attributes jsonb_path_ops)
 products_color_idx        | CREATE INDEX products_color_idx ON public.products USING btree (((attributes ->> 'color'::text)))
 products_tags_idx         | CREATE INDEX products_tags_idx ON public.products USING gin (tags)
 products_search_idx       | CREATE INDEX products_search_idx ON public.products USING gin (search)
(8 rows)
```

In psql, `\di+` lists indexes with sizes.

---

## 8.20 Index maintenance in production

🟡 **Important**

### Bloat and REINDEX

Updates and deletes leave dead entries in indexes. `VACUUM` marks their space reusable, but an index
that saw heavy churn can stay larger than necessary (**bloat**), making scans touch more pages.
Rebuilding produces a compact index:

```sql
REINDEX INDEX CONCURRENTLY orders_user_created_idx;    -- PostgreSQL 12+: no write blocking
```

```text
REINDEX
```

`REINDEX CONCURRENTLY` builds a new copy alongside the old one and swaps them. Plain `REINDEX` blocks
writes (and reads that use the index). Rebuild when monitoring shows an index much larger than a freshly
built one would be (estimation queries and the `pgstattuple` extension help; chapter 16), or after
mass deletes.

### Production checklist for index changes

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Step                               │ Why                           │
╞════════════════════════════════════╪═══════════════════════════════╡
│ Test the query with EXPLAIN        │ Plans on 100 rows tell you    │
│ ANALYZE on production-like data    │ nothing                       │
├────────────────────────────────────┼───────────────────────────────┤
│ CREATE INDEX CONCURRENTLY (outside │ Do not block writes           │
│ a transaction)                     │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ SET lock_timeout before DDL        │ Give up instead of queueing   │
│                                    │ all traffic behind a lock     │
├────────────────────────────────────┼───────────────────────────────┤
│ Watch for INVALID indexes after    │ They cost writes and help     │
│ failures                           │ nobody                        │
├────────────────────────────────────┼───────────────────────────────┤
│ ANALYZE after creating expression  │ Collect statistics for the    │
│ indexes                            │ expression                    │
├────────────────────────────────────┼───────────────────────────────┤
│ Monitor idx_scan after a few weeks │ Confirm the index is used     │
├────────────────────────────────────┼───────────────────────────────┤
│ Drop with DROP INDEX CONCURRENTLY  │ Same reason as creating       │
│                                    │ concurrently                  │
└────────────────────────────────────┴───────────────────────────────┘
```

---

## 8.21 An indexing strategy for application developers

🟢 **Essential**

### Start with these (almost always)

1. **Primary keys** (automatic).
2. **Unique constraints** for business rules (automatic index): email, slug, external IDs.
3. **Every foreign key column**, unless a composite index already starts with it (chapter 5.8).
4. **The columns behind your main list endpoints**: `WHERE tenant/user = $1 ORDER BY created_at DESC`
   → `(user_id, created_at)`.

### Then add indexes driven by real queries

```mermaid
flowchart LR
    A["Find slow or frequent queries<br/>pg_stat_statements, logs, APM (ch 12)"] --> B["EXPLAIN ANALYZE<br/>on production-like data"]
    B --> C["Design the index<br/>equality, sort, range; partial? expression?"]
    C --> D["CREATE INDEX CONCURRENTLY"]
    D --> E["Verify the plan and timing"]
    E --> F["Monitor idx_scan;<br/>remove unused indexes"]
    F --> A
```

### Patterns that cover most applications

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Query pattern                   │ Index                            │
╞═════════════════════════════════╪══════════════════════════════════╡
│ WHERE fk_id = $1                │ (fk_id)                          │
├─────────────────────────────────┼──────────────────────────────────┤
│ WHERE tenant_id = $1 AND ...    │ (tenant_id, created_at DESC)     │
│ ORDER BY created_at DESC LIMIT  │                                  │
│ n                               │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ WHERE user_id = $1 AND status = │ (user_id, status, created_at)    │
│ $2 ORDER BY created_at          │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Work queues: WHERE status =     │ Partial: (created_at) WHERE      │
│ 'pending' ORDER BY created_at   │ status = 'pending'               │
├─────────────────────────────────┼──────────────────────────────────┤
│ Soft delete: most queries add   │ Partial indexes WHERE deleted_at │
│ deleted_at IS NULL              │ IS NULL                          │
├─────────────────────────────────┼──────────────────────────────────┤
│ Login: WHERE lower(email) =     │ Unique expression index on       │
│ lower($1)                       │ lower(email)                     │
├─────────────────────────────────┼──────────────────────────────────┤
│ Keyset pagination ORDER BY      │ (created_at DESC, id DESC),      │
│ created_at DESC, id DESC        │ prefixed by tenant if filtered   │
├─────────────────────────────────┼──────────────────────────────────┤
│ Search box ILIKE '%term%'       │ GIN (name gin_trgm_ops)          │
├─────────────────────────────────┼──────────────────────────────────┤
│ Full-text search                │ GIN on a generated tsvector      │
│                                 │ column                           │
├─────────────────────────────────┼──────────────────────────────────┤
│ jsonb @> filters                │ GIN (col jsonb_path_ops)         │
├─────────────────────────────────┼──────────────────────────────────┤
│ Frequent jsonb key equality /   │ B-tree on ((col->>'key')), or    │
│ sorting                         │ promote to a column              │
├─────────────────────────────────┼──────────────────────────────────┤
│ tags @> / &&                    │ GIN (tags)                       │
├─────────────────────────────────┼──────────────────────────────────┤
│ Time ranges on huge append-only │ BRIN (created_at)                │
│ logs                            │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ No-overlap rules                │ GiST via EXCLUDE (ch 05.10)      │
└─────────────────────────────────┴──────────────────────────────────┘
```

🍃 If you are migrating from MongoDB, list the indexes you had (`db.collection.getIndexes()`) as a
starting point; most translate directly, and compound indexes keep the same column order.

---

## Common mistakes

```text
┌──────────────────────┬─────────────────┬───────────────────────────┐
│ Mistake              │ Consequence     │ Fix                       │
╞══════════════════════╪═════════════════╪═══════════════════════════╡
│ No index on foreign  │ Slow joins,     │ Index every FK column     │
│ key columns          │ slow parent     │                           │
│                      │ deletes and     │                           │
│                      │ cascades        │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Composite index with │ Index used but  │ Equality columns first,   │
│ the wrong column     │ scans almost    │ then sort, then range     │
│ order                │ everything (44  │                           │
│                      │ ms vs 0.06 ms)  │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Single-column        │ Slow writes,    │ Composite and partial     │
│ indexes on every     │ wasted memory,  │ indexes for real queries  │
│ column               │ rarely used     │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Indexing             │ Ignored for     │ Partial index for rare    │
│ low-cardinality      │ common values   │ values, or second column  │
│ columns alone        │                 │ of a composite            │
│ (status, boolean)    │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Functions or casts   │ Seq Scan        │ Ranges on the raw column; │
│ on indexed columns   │                 │ expression index          │
│ in WHERE             │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Parameters with the  │ Seq Scan        │ Match parameter and       │
│ wrong type (numeric  │                 │ column types              │
│ for bigint)          │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Expression in query  │ Index ignored   │ One normalization, used   │
│ differs from the     │                 │ everywhere                │
│ expression index     │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ LIKE '%x%' or ILIKE  │ Seq Scan        │ pg_trgm GIN index         │
│ with a B-tree        │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ 'x' = ANY(array_col) │ Seq Scan        │ array_col @> ARRAY['x']   │
│ with a GIN index     │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ ->> equality with    │ Seq Scan        │ @> containment, or a      │
│ only a GIN index on  │                 │ B-tree expression index   │
│ jsonb                │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ OFFSET pagination on │ Reads all       │ Keyset pagination         │
│ deep pages           │ skipped rows    │                           │
│                      │ even with an    │                           │
│                      │ index           │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ CREATE INDEX without │ Writes blocked  │ CREATE INDEX CONCURRENTLY │
│ CONCURRENTLY in      │ for the whole   │                           │
│ production           │ build           │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Ignoring INVALID     │ Write cost, no  │ Find with indisvalid;     │
│ indexes after a      │ benefit         │ drop and recreate         │
│ failed concurrent    │                 │                           │
│ build                │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Testing index usage  │ Misleading Seq  │ Test on production-sized  │
│ on tiny dev data     │ Scans or false  │ data                      │
│                      │ confidence      │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Never removing       │ Slower writes   │ Review idx_scan           │
│ indexes              │ forever         │ regularly; drop redundant │
│                      │                 │ indexes                   │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Not running ANALYZE  │ Bad estimates,  │ ANALYZE after imports and │
│ after bulk loads     │ bad plans       │ migrations                │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ BRIN on randomly     │ Useless index   │ Check                     │
│ ordered columns      │                 │ pg_stats.correlation; use │
│                      │                 │ B-tree                    │
└──────────────────────┴─────────────────┴───────────────────────────┘
```

---

## Best practices

1. **Index foreign keys and the filters of your main endpoints** first.
2. **Design indexes for queries**, not columns: equality → sort → range.
3. **Prefer one well-chosen composite index** over several single-column ones.
4. **Use partial indexes** for work queues, active subsets and rare values.
5. **Use expression indexes** for normalized lookups, and keep query expressions identical.
6. **Keep the indexed column alone** on one side of every comparison, with matching types.
7. **Pick the right type**: B-tree by default; GIN for jsonb, arrays and text search; BRIN for huge
   time-ordered logs; GiST for ranges and exclusions.
8. **Use keyset pagination** with an index on the sort key plus a unique tie-breaker.
9. **Use `INCLUDE` sparingly** for hot read paths that can become index-only scans.
10. **Build and drop indexes `CONCURRENTLY`** in production, with `lock_timeout`.
11. **Measure with `EXPLAIN (ANALYZE)`** on realistic data before and after every index.
12. **Review regularly**: unused (`idx_scan = 0`), redundant (prefix duplicates), invalid and bloated
    indexes.

---

## Key takeaways

- An index maps values to row locations in a sorted structure; it speeds reads, slows writes, uses
  space, and never changes results.
- The B-tree is the default and supports equality, ranges, sorting and `IN`; it finds any value in
  3-4 page reads.
- Plans show **Seq Scan**, **Index Scan**, **Index Only Scan** or **Bitmap** scans; `Rows Removed by
  Filter` reveals wasted work.
- The planner uses an index only when it is cheaper: low-selectivity conditions and tiny tables use
  sequential scans, correctly.
- Sorted indexes make `ORDER BY ... LIMIT` and keyset pagination instant; `OFFSET` still reads every
  skipped row.
- Composite indexes follow the **leftmost-prefix** rule; column order (equality, sort, range) can make
  a 700x difference. PostgreSQL 18 adds skip scan for low-cardinality leading columns.
- `INCLUDE` enables index-only scans; the visibility map (VACUUM) decides whether the table is skipped.
- Partial indexes index only the rows you query: smaller and faster.
- Expression indexes serve `lower(email)`-style conditions, but only when the expression matches exactly.
- Indexes are ignored when the column is wrapped in a function or cast, types mismatch, the column is not
  leading, a wildcard leads, or statistics are stale.
- GIN serves jsonb `@>`, arrays `@>`/`&&`, trigram `ILIKE '%x%'` and full-text search; BRIN serves huge
  time-ordered tables at a tiny size; GiST serves ranges and exclusion constraints.
- Indexes multiply write cost (10x for 5 indexes in the lab) and block HOT updates when indexed columns
  change.
- Create and drop indexes `CONCURRENTLY` in production; find unused, redundant and invalid indexes with
  the catalog views.

---

## Practical exercise

Reload the lab ([sql/08-index-lab.sql](sql/08-index-lab.sql)) so that only primary keys exist. For each
query, run it with `EXPLAIN (ANALYZE, TIMING OFF, COSTS OFF)`, design **one** index (or decide that none
is appropriate), create it, and compare the plan and execution time.

1. A user's orders from the last year, newest first:
   `SELECT id, total, created_at FROM orders WHERE user_id = 777 AND created_at >= '2025-11-01' ORDER BY created_at DESC LIMIT 20;`
2. A finance report: `SELECT count(*) FROM orders WHERE status = 'cancelled' AND created_at >= '2026-01-01';`
3. Login: `SELECT id FROM users WHERE lower(email) = lower('User4242@example.com') AND deleted_at IS NULL;`
   The index should also **guarantee** that no two active users share an email, ignoring case.
4. The product search box: `SELECT id, name FROM products WHERE name ILIKE '%ergonomic chair 4%' LIMIT 20;`
5. A filter page: `SELECT count(*) FROM products WHERE attributes @> '{"warranty_years": 3}' AND tags @> ARRAY['new'];`
6. Analytics: `SELECT path, count(*) FROM page_views WHERE viewed_at >= '2026-05-01' AND viewed_at < '2026-05-08' GROUP BY path ORDER BY path;`
   Choose the **smallest** index that helps.
7. A colleague proposes `CREATE INDEX ON users (status)` for `SELECT * FROM users WHERE status = 'active'`.
   What will happen, and what would you suggest instead?
8. This query is slow even though an index on `(user_id, created_at)` exists. Why, and how do you fix it?
   `SELECT count(*), sum(total) FROM orders WHERE user_id = 42 AND extract(year FROM created_at) = 2025;`

<details>
<summary><strong>Show solutions</strong></summary>

**1.** Composite index: equality (`user_id`), then sort/range (`created_at`).

```sql
CREATE INDEX orders_user_id_created_at_idx ON orders (user_id, created_at DESC);
```

Before (Parallel Seq Scan, 35.8 ms) → after:

```text
 Limit (actual rows=1 loops=1)
   ->  Index Scan using orders_user_id_created_at_idx on orders (actual rows=1 loops=1)
         Index Cond: ((user_id = 777) AND (created_at >= '2025-11-01 00:00:00+00'::timestamp with time zone))
 Execution Time: 0.110 ms
```

Both conditions are in `Index Cond`, and no sort is needed.

**2.** Partial index: only 5% of orders are cancelled.

```sql
CREATE INDEX orders_cancelled_created_at_idx ON orders (created_at) WHERE status = 'cancelled';
```

Before (Parallel Seq Scan, 38.8 ms) → after:

```text
 Aggregate (actual rows=1 loops=1)
   ->  Index Only Scan using orders_cancelled_created_at_idx on orders (actual rows=14507 loops=1)
         Index Cond: (created_at >= '2026-01-01 00:00:00+00'::timestamp with time zone)
         Heap Fetches: 0
 Execution Time: 3.314 ms
```

1.1 MB, compared with about 21 MB for an index on `created_at` covering all orders.

**3.** A unique, partial, expression index: one index gives both speed and the guarantee.

```sql
CREATE UNIQUE INDEX users_email_active_key ON users (lower(email)) WHERE deleted_at IS NULL;
```

Before (Seq Scan, 46 ms) → after:

```text
 Index Scan using users_email_active_key on users (actual rows=1 loops=1)
   Index Cond: (lower(email) = 'user4242@example.com'::text)
 Execution Time: 0.098 ms
```

Note that `deleted_at IS NULL` disappeared from the plan: the partial index already guarantees it.

**4.** Trigram GIN index.

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
```

Before (Seq Scan, 35.8 ms) → after:

```text
 Limit (actual rows=20 loops=1)
   ->  Bitmap Heap Scan on products (actual rows=20 loops=1)
         Recheck Cond: (name ~~* '%ergonomic chair 4%'::text)
         Heap Blocks: exact=20
         ->  Bitmap Index Scan on products_name_trgm_idx (actual rows=139 loops=1)
               Index Cond: (name ~~* '%ergonomic chair 4%'::text)
 Execution Time: 1.527 ms
```

**5.** Two GIN indexes, combined with `BitmapAnd`.

```sql
CREATE INDEX products_attributes_idx ON products USING gin (attributes jsonb_path_ops);
CREATE INDEX products_tags_idx       ON products USING gin (tags);
```

Before (Seq Scan, 13.7 ms) → after (6.7 ms):

```text
 Aggregate (actual rows=1 loops=1)
   ->  Bitmap Heap Scan on products (actual rows=6728 loops=1)
         Recheck Cond: ((attributes @> '{"warranty_years": 3}'::jsonb) AND (tags @> '{new}'::text[]))
         ->  BitmapAnd (actual rows=0 loops=1)
               ->  Bitmap Index Scan on products_attributes_idx (actual rows=16856 loops=1)
               ->  Bitmap Index Scan on products_tags_idx (actual rows=19934 loops=1)
 Execution Time: 6.653 ms
```

Only a 2x gain: each condition matches a third of the table. On a table this size, either is acceptable;
the indexes matter more as the table grows and filters get more selective.

**6.** BRIN: 24 kB, and the data is perfectly time-ordered.

```sql
CREATE INDEX page_views_viewed_at_brin ON page_views USING brin (viewed_at);
```

Before (Parallel Seq Scan, 60 ms) → after (20.7 ms), with `Heap Blocks: lossy=530`. A B-tree would be
faster (about 2 ms in 8.17) but 1,800 times larger. For an analytics query run a few times a day, BRIN is
the better trade-off. The result:

```text
   path    | count
-----------+-------
 /         | 14546
 /account  | 14308
 /cart     | 14278
 /checkout | 14197
 /products | 14572
 /search   | 14499
(6 rows)
```

**7.** 95% of users are active, so `SELECT * ... WHERE status = 'active'` will use a **Seq Scan** anyway
(24 ms in 8.7), and the index adds write cost for nothing. If the application needs fast access to
**rare** statuses (banned, pending), create a partial index for those:

```sql
CREATE INDEX users_rare_status_idx ON users (status) WHERE status <> 'active';   -- 56 kB vs 696 kB
```

If the real need is "recent active users", index what that query sorts by:
`(created_at) WHERE status = 'active' AND deleted_at IS NULL` (section 8.11).

**8.** `extract(year FROM created_at)` wraps the column in a function, so only `user_id` is answered by
the index; the year is checked as a `Filter` on each of the user's orders:

```text
         Recheck Cond: (user_id = 42)
         Filter: (EXTRACT(year FROM created_at) = '2025'::numeric)
         Rows Removed by Filter: 3
```

Here the user has only 4 orders, so it is still fast, but for a customer with 50,000 orders it reads all
of them. Rewrite the year as a range so both columns are used by the index:

```sql
SELECT count(*), sum(total)
FROM orders
WHERE user_id = 42 AND created_at >= '2025-01-01' AND created_at < '2026-01-01';
```

```text
         ->  Bitmap Index Scan on orders_user_id_created_at_idx (actual rows=1 loops=1)
               Index Cond: ((user_id = 42) AND (created_at >= '2025-01-01 00:00:00+00'::timestamp with time zone) AND (created_at < '2026-01-01 00:00:00+00'::timestamp with time zone))
```

Result: `count = 1, sum = 116.30`.

**Final check:** list your new indexes and their sizes:

```text
              index              |  size
---------------------------------+---------
 orders_user_id_created_at_idx   | 30 MB
 orders_cancelled_created_at_idx | 1120 kB
 users_email_active_key          | 3792 kB
 products_name_trgm_idx          | 2080 kB
 products_attributes_idx         | 304 kB
 products_tags_idx               | 168 kB
 page_views_viewed_at_brin       | 24 kB
```

</details>

---

## Related files

- Previous: [07-CTEs-and-Window-Functions.md](07-CTEs-and-Window-Functions.md)
- Next: [09-Transactions.md](09-Transactions.md)
- Unique indexes, foreign keys and constraints: [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md)
- Keyset pagination: [02-SQL-Essentials.md § 2.8](02-SQL-Essentials.md#28-limit-offset-and-pagination)
- How joins use indexes: [06-Joins-and-Subqueries.md § 6.19](06-Joins-and-Subqueries.md#619-how-postgresql-executes-joins)
- JSONB in depth: [10-JSON-and-JSONB.md](10-JSON-and-JSONB.md)
- EXPLAIN, statistics, pg_stat_statements, VACUUM: [12-Query-Optimization.md](12-Query-Optimization.md)
- Creating indexes in migrations (CONCURRENTLY): [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)

**Sources**

- Indexes (all chapters) — <https://www.postgresql.org/docs/17/indexes.html>
- Index types — <https://www.postgresql.org/docs/17/indexes-types.html>
- Multicolumn indexes — <https://www.postgresql.org/docs/17/indexes-multicolumn.html>
- Index-only scans and covering indexes — <https://www.postgresql.org/docs/17/indexes-index-only-scans.html>
- Partial indexes — <https://www.postgresql.org/docs/17/indexes-partial.html>
- Indexes on expressions — <https://www.postgresql.org/docs/17/indexes-expressional.html>
- Operator classes (text_pattern_ops) — <https://www.postgresql.org/docs/17/indexes-opclass.html>
- CREATE INDEX (CONCURRENTLY, INCLUDE) — <https://www.postgresql.org/docs/17/sql-createindex.html>
- REINDEX — <https://www.postgresql.org/docs/17/sql-reindex.html>
- GIN, BRIN, GiST — <https://www.postgresql.org/docs/17/gin.html>, <https://www.postgresql.org/docs/17/brin.html>, <https://www.postgresql.org/docs/17/gist.html>
- pg_trgm — <https://www.postgresql.org/docs/17/pgtrgm.html>
- Full-text search — <https://www.postgresql.org/docs/17/textsearch.html>
- Heap-only tuples (HOT) — <https://www.postgresql.org/docs/17/storage-hot.html>
- PostgreSQL 18 release notes (B-tree skip scan) — <https://www.postgresql.org/docs/18/release-18.html>
- MongoDB compound indexes (and the equality-sort-range guideline), for comparison — <https://www.mongodb.com/docs/manual/core/indexes/index-types/index-compound/>
