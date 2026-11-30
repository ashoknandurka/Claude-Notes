# Chapter 7 — CTEs and Window Functions

> **Goal of this chapter:** write complex queries that stay readable, and answer analytical
> questions that `GROUP BY` alone cannot. You will learn Common Table Expressions (`WITH`), how
> PostgreSQL inlines or materializes them, data-modifying CTEs that change several tables in one
> statement, recursive CTEs for trees and graphs (with cycle protection), and window functions:
> ranking, running totals, moving averages, period-over-period comparisons, frames, deduplication,
> top-N per group and "gaps and islands" streaks.
>
> **Prerequisites:** [02-SQL-Essentials.md](02-SQL-Essentials.md) (GROUP BY),
> [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md) (derived tables, LATERAL).
> **Next:** [08-Indexes.md](08-Indexes.md)

---

## Table of contents

**Common Table Expressions**
- [7.1 Setup](#71-setup)
- [7.2 What a CTE is](#72-what-a-cte-is)
- [7.3 Several CTEs: building a query in steps](#73-several-ctes-building-a-query-in-steps)
- [7.4 How PostgreSQL executes CTEs: inlining and MATERIALIZED](#74-how-postgresql-executes-ctes-inlining-and-materialized)
- [7.5 Data-modifying CTEs](#75-data-modifying-ctes)
- [7.6 Recursive CTEs](#76-recursive-ctes)
- [7.7 Trees: descendants, ancestors, paths](#77-trees-descendants-ancestors-paths)
- [7.8 Graphs and cycles: CYCLE and SEARCH](#78-graphs-and-cycles-cycle-and-search)
- [7.9 Filling gaps with generate_series](#79-filling-gaps-with-generate_series)

**Window functions**
- [7.10 What a window function is](#710-what-a-window-function-is)
- [7.11 OVER, PARTITION BY and ORDER BY](#711-over-partition-by-and-order-by)
- [7.12 Ranking: row_number, rank, dense_rank, ntile](#712-ranking-row_number-rank-dense_rank-ntile)
- [7.13 Filtering on window results: top N per group and deduplication](#713-filtering-on-window-results-top-n-per-group-and-deduplication)
- [7.14 Running totals and moving averages](#714-running-totals-and-moving-averages)
- [7.15 Window frames: ROWS, RANGE, GROUPS](#715-window-frames-rows-range-groups)
- [7.16 lag and lead: comparing with previous and next rows](#716-lag-and-lead-comparing-with-previous-and-next-rows)
- [7.17 first_value, last_value, nth_value](#717-first_value-last_value-nth_value)
- [7.18 Percentages, percentiles and distributions](#718-percentages-percentiles-and-distributions)
- [7.19 Gaps and islands: finding streaks](#719-gaps-and-islands-finding-streaks)
- [7.20 Window functions with GROUP BY, and where they run](#720-window-functions-with-group-by-and-where-they-run)
- [7.21 Performance notes](#721-performance-notes)

**Wrap-up**
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 7.1 Setup

🟢 **Essential**

This chapter uses the shop database from chapter 6 plus a few extra tables (a deeper category tree,
customer logins and monthly revenue per region):

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/06-shop.sql     # shop (resets it)
docker exec -i pg-learn psql -U dev -d shop  < sql/07-extras.sql   # extras for this chapter
docker exec -it pg-learn psql -U dev -d shop
```

Scripts: [sql/06-shop.sql](sql/06-shop.sql), [sql/07-extras.sql](sql/07-extras.sql). Then
`\pset null '(null)'`.

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Extra table / data      │ Contents                                 │
╞═════════════════════════╪══════════════════════════════════════════╡
│ categories (4 more      │ Keyboards and Mice under Computer        │
│ rows)                   │ Accessories; Mechanical Keyboards under  │
│                         │ Keyboards; Office Chairs under Furniture │
├─────────────────────────┼──────────────────────────────────────────┤
│ logins (customer_id,    │ Asha: Nov 1, 2, 3, 5, 6, 10. Ben: Nov 2, │
│ login_date)             │ 3, 4, 5. Chen: Nov 7                     │
├─────────────────────────┼──────────────────────────────────────────┤
│ monthly_revenue         │ January to June 2026 for APAC and EMEA   │
│ (region, month,         │                                          │
│ revenue)                │                                          │
└─────────────────────────┴──────────────────────────────────────────┘
```

---

# Part 1 — Common Table Expressions

## 7.2 What a CTE is

🟢 **Essential**

A **Common Table Expression (CTE)** is a named subquery defined at the start of a statement with
`WITH`. The main query then uses it like a table.

```sql
WITH name AS (
    SELECT ...          -- the CTE: a named, temporary result
)
SELECT ... FROM name;   -- the main query
```

In chapter 6 we computed the average order value with a derived table. The same query as a CTE:

```sql
WITH order_totals AS (
    SELECT o.id, o.customer_id, sum(oi.quantity * oi.unit_price) AS total
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status <> 'cancelled'
    GROUP BY o.id
)
SELECT round(avg(total), 2) AS avg_order_value,
       max(total)           AS largest_order,
       count(*)             AS orders
FROM order_totals;
```

```text
 avg_order_value | largest_order | orders
-----------------+---------------+--------
          206.42 |        473.50 |      6
(1 row)
```

The logic is identical to `FROM (SELECT ...) AS order_totals`, but it reads **top to bottom**: first
"compute each order's total", then "summarize the totals". The CTE exists only for this one
statement.

### Why CTEs matter

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Benefit              │ Explanation                                 │
╞══════════════════════╪═════════════════════════════════════════════╡
│ Readability          │ Each step has a name; the query reads like  │
│                      │ a recipe instead of nested parentheses      │
├──────────────────────┼─────────────────────────────────────────────┤
│ Reuse within the     │ The same CTE can be referenced several      │
│ statement            │ times                                       │
├──────────────────────┼─────────────────────────────────────────────┤
│ Recursion            │ WITH RECURSIVE is the only way to walk      │
│                      │ trees and graphs in one query (7.6)         │
├──────────────────────┼─────────────────────────────────────────────┤
│ Data-modifying steps │ INSERT / UPDATE / DELETE inside WITH can    │
│                      │ chain changes in one statement (7.5)        │
├──────────────────────┼─────────────────────────────────────────────┤
│ Debugging            │ Run each CTE on its own to check            │
│                      │ intermediate results                        │
└──────────────────────┴─────────────────────────────────────────────┘
```

🍃 **MongoDB comparison:** a CTE chain is similar to a sequence of aggregation pipeline stages where
each stage has a name. Unlike a pipeline, later CTEs can reference **any** earlier CTE, not just the
previous stage, and the final query can join several of them.

---

## 7.3 Several CTEs: building a query in steps

🟢 **Essential**

Separate CTEs with commas. Each can use the ones defined before it:

```sql
WITH order_totals AS (                            -- step 1: one row per order
    SELECT o.id, o.customer_id, sum(oi.quantity * oi.unit_price) AS total
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status <> 'cancelled'
    GROUP BY o.id
),
customer_value AS (                               -- step 2: one row per customer
    SELECT customer_id, count(*) AS orders, sum(total) AS lifetime_value
    FROM order_totals
    GROUP BY customer_id
)
SELECT c.full_name,                               -- step 3: every customer, with a tier
       coalesce(cv.orders, 0)         AS orders,
       coalesce(cv.lifetime_value, 0) AS lifetime_value,
       CASE
           WHEN cv.lifetime_value >= 400 THEN 'gold'
           WHEN cv.lifetime_value >= 100 THEN 'silver'
           WHEN cv.lifetime_value > 0    THEN 'bronze'
           ELSE 'none'
       END AS tier
FROM customers c
LEFT JOIN customer_value cv ON cv.customer_id = c.id
ORDER BY lifetime_value DESC, c.id;
```

```text
  full_name  | orders | lifetime_value |  tier
-------------+--------+----------------+--------
 Ben Carter  |      1 |         473.50 | gold
 Asha Rao    |      3 |         386.99 | silver
 Dina Shah   |      1 |         329.00 | silver
 Chen Li     |      1 |          49.00 | bronze
 Eli Novak   |      0 |              0 | none
 Fatima Khan |      0 |              0 | none
(6 rows)
```

Each CTE has a clear **grain** (one row per order, then one row per customer), which is exactly the
discipline that prevents the row-multiplication bugs from chapter 6.12.

### Referencing a CTE more than once

```sql
WITH order_totals AS (
    SELECT o.id, sum(oi.quantity * oi.unit_price) AS total
    FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status <> 'cancelled'
    GROUP BY o.id
)
SELECT id, total,
       round(total / (SELECT sum(total) FROM order_totals) * 100, 1) AS pct_of_revenue
FROM order_totals
WHERE total > (SELECT avg(total) FROM order_totals)
ORDER BY total DESC;
```

```text
 id | total  | pct_of_revenue
----+--------+----------------
  3 | 473.50 |           38.2
  5 | 329.00 |           26.6
(2 rows)
```

`order_totals` is used three times. Written with derived tables, the same subquery would be copied
three times.

### CTE vs subquery vs view vs temporary table

```text
┌──────────────────┬──────────────────┬──────────────────────────────┐
│ Tool             │ Scope            │ Use when                     │
╞══════════════════╪══════════════════╪══════════════════════════════╡
│ Subquery /       │ Inside one       │ Small, used once, short      │
│ derived table    │ clause           │                              │
├──────────────────┼──────────────────┼──────────────────────────────┤
│ CTE (WITH)       │ One statement    │ Multi-step logic, reuse      │
│                  │                  │ within the statement,        │
│                  │                  │ recursion                    │
├──────────────────┼──────────────────┼──────────────────────────────┤
│ View (ch 11)     │ Permanent,       │ The same logic is needed by  │
│                  │ shared           │ many queries or other teams  │
├──────────────────┼──────────────────┼──────────────────────────────┤
│ Temporary table  │ One session (or  │ A large intermediate result  │
│                  │ transaction)     │ reused by several            │
│                  │                  │ statements, possibly indexed │
├──────────────────┼──────────────────┼──────────────────────────────┤
│ Materialized     │ Permanent,       │ Expensive reports that can   │
│ view (ch 11)     │ stored,          │ be slightly stale            │
│                  │ refreshed        │                              │
└──────────────────┴──────────────────┴──────────────────────────────┘
```

---

## 7.4 How PostgreSQL executes CTEs: inlining and MATERIALIZED

🟡 **Important** — a frequent source of outdated advice online.

Until PostgreSQL 11, every CTE was **materialized**: computed once, stored in memory, and then read
in full. Conditions from the main query could not be pushed into it, so CTEs were an "optimization
fence" and sometimes much slower than the equivalent subquery.

Since **PostgreSQL 12**, a CTE that is **not recursive, has no side effects and is referenced only
once** is **inlined**: the planner treats it exactly like a subquery and can push conditions into it.

```sql
EXPLAIN (COSTS OFF)
WITH c AS (SELECT * FROM customers)
SELECT * FROM c WHERE id = 1;
```

```text
                  QUERY PLAN
----------------------------------------------
 Index Scan using customers_pkey on customers
   Index Cond: (id = 1)
(2 rows)
```

The `WHERE id = 1` went straight into the CTE, and the primary key index was used. Forcing
materialization changes the plan:

```sql
EXPLAIN (COSTS OFF)
WITH c AS MATERIALIZED (SELECT * FROM customers)
SELECT * FROM c WHERE id = 1;
```

```text
          QUERY PLAN
-------------------------------
 CTE Scan on c
   Filter: (id = 1)
   CTE c
     ->  Seq Scan on customers
(4 rows)
```

Now the whole table is read into the CTE first, and filtered afterwards.

```text
┌────────────────────────────┬──────────────────┬────────────────────┐
│ CTE is...                  │ Default          │ Override           │
│                            │ behaviour        │                    │
│                            │ (PostgreSQL 12+) │                    │
╞════════════════════════════╪══════════════════╪════════════════════╡
│ Referenced once, no side   │ Inlined (like a  │ AS MATERIALIZED to │
│ effects                    │ subquery)        │ force computing it │
│                            │                  │ once               │
├────────────────────────────┼──────────────────┼────────────────────┤
│ Referenced two or more     │ Materialized     │ AS NOT             │
│ times                      │ (computed once)  │ MATERIALIZED to    │
│                            │                  │ inline each        │
│                            │                  │ reference          │
├────────────────────────────┼──────────────────┼────────────────────┤
│ Recursive                  │ Always           │ -                  │
│                            │ materialized     │                    │
├────────────────────────────┼──────────────────┼────────────────────┤
│ Data-modifying             │ Always executed  │ -                  │
│ (INSERT/UPDATE/DELETE)     │ exactly once     │                    │
└────────────────────────────┴──────────────────┴────────────────────┘
```

When to override:

- **`MATERIALIZED`**: the CTE is expensive (or calls a volatile function) and you want it computed
  exactly once, or the planner keeps choosing a bad plan when it is inlined.
- **`NOT MATERIALIZED`**: a CTE referenced twice is large, but each reference filters it heavily
  through an index.

**Rule:** write CTEs for readability; on modern PostgreSQL they cost nothing in the common case.
Check with `EXPLAIN` (chapter 12) only when a query is slow.

---

## 7.5 Data-modifying CTEs

🟡 **Important** — a PostgreSQL feature with no equivalent in most other databases.

`INSERT`, `UPDATE` and `DELETE` can appear inside `WITH`, and with `RETURNING` they pass their rows to
the next step. Several changes then happen in **one statement**, which is automatically atomic.

### Move rows to an archive table

```sql
CREATE TABLE archived_orders (LIKE orders);          -- same columns and NOT NULLs, no identity

WITH moved AS (
    DELETE FROM orders
    WHERE status = 'cancelled'
    RETURNING *
)
INSERT INTO archived_orders
SELECT * FROM moved
RETURNING id, status;
```

```text
 id |  status
----+-----------
  6 | cancelled
(1 row)

INSERT 0 1
```

The delete and the insert succeed or fail together. (Deleting the order also deletes its items through
`ON DELETE CASCADE`; a real archive would move the items too, with another CTE.)

> ⚠️ **`LIKE orders INCLUDING ALL` copies the identity column** (`GENERATED ALWAYS`), so the
> `INSERT ... SELECT *` then fails with `cannot insert a non-DEFAULT value into column "id"`. Plain
> `LIKE orders` copies only column names, types and NOT NULL constraints, which is what an archive
> table needs. (Alternatively, insert with `OVERRIDING SYSTEM VALUE`.)

### Create related rows with generated IDs in one statement

A new customer, their first order and its line item, with each step using the ID created by the
previous one:

```sql
WITH new_customer AS (
    INSERT INTO customers (email, full_name, country)
    VALUES ('gita@example.com', 'Gita Patel', 'India')
    RETURNING id
), new_order AS (
    INSERT INTO orders (customer_id, status, placed_at)
    SELECT id, 'pending', '2026-11-28 10:00+00' FROM new_customer
    RETURNING id
)
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT new_order.id, p.id, 1, p.price
FROM new_order, products p
WHERE p.sku = 'KB-001'
RETURNING order_id, product_id, unit_price;
```

```text
 order_id | product_id | unit_price
----------+------------+------------
        8 |          1 |      89.99
(1 row)
```

One round trip from Node.js instead of three, and no explicit transaction needed.

### Rules to know

- Every data-modifying CTE runs **exactly once**, even if the main query does not read its output.
- All sub-statements see the **same snapshot** of the data, taken before the statement started. A
  `SELECT` in the same `WITH` does **not** see rows inserted by a sibling CTE; pass data along
  through `RETURNING` instead.
- Do not modify the **same row twice** in one statement (for example two CTEs updating the same row):
  the result is unpredictable.
- For complex multi-step business operations, an explicit transaction in application code
  (chapter 9) is often clearer. Data-modifying CTEs shine for short, mechanical chains like the ones
  above.

---

## 7.6 Recursive CTEs

🟢 **Essential** — the standard way to query trees: categories, comment threads, org charts,
folder structures, bill of materials.

A recursive CTE has two parts joined by `UNION ALL`:

```sql
WITH RECURSIVE name AS (
    -- 1. anchor (non-recursive) part: the starting rows
    SELECT ...
    UNION ALL
    -- 2. recursive part: references "name"; runs again on the rows produced by the previous step
    SELECT ... FROM ... JOIN name ON ...
)
SELECT ... FROM name;
```

The simplest example, counting from 1 to 5:

```sql
WITH RECURSIVE counter(n) AS (
    SELECT 1                                   -- anchor
    UNION ALL
    SELECT n + 1 FROM counter WHERE n < 5      -- recursive step with a stop condition
)
SELECT n FROM counter;
```

```text
 n
---
 1
 2
 3
 4
 5
(5 rows)
```

### How it runs

```mermaid
flowchart TD
    A["Run the anchor query<br/>result: {1}"] --> B["Working set = {1}"]
    B --> C["Run the recursive part using ONLY the working set<br/>produces {2}"]
    C --> D{"Any new rows?"}
    D -- "Yes" --> E["Add them to the result<br/>working set = new rows"]
    E --> C
    D -- "No" --> F["Stop. Return all rows collected"]
```

Each iteration sees only the rows produced by the **previous** iteration, not the whole result so far.
The recursion stops when an iteration produces **no new rows**, so every recursive CTE needs a
condition that eventually becomes false: `WHERE n < 5`, or reaching the leaves of a tree.

### ⚠️ Infinite recursion

Without a stop condition, the query runs until it exhausts memory or a timeout:

```sql
SET statement_timeout = '2s';
WITH RECURSIVE forever(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM forever)
SELECT count(*) FROM forever;
```

```text
ERROR:  canceling statement due to statement timeout
```

Protections: a stop condition, a **depth limit** (`WHERE depth < 20`), cycle detection (7.8), and a
`statement_timeout` on the application's database role (chapter 15).

---

## 7.7 Trees: descendants, ancestors, paths

🟢 **Essential**

The category tree (after loading the extras) has three levels below Electronics:

```text
Electronics
├── Computer Accessories
│   ├── Keyboards
│   │   └── Mechanical Keyboards
│   └── Mice
└── Audio
Furniture
└── Office Chairs
Garden
```

### The whole tree, with depth and path

```sql
WITH RECURSIVE tree AS (
    SELECT id, name, parent_id, 0 AS depth, name::text AS path
    FROM categories
    WHERE parent_id IS NULL                              -- anchor: the roots
    UNION ALL
    SELECT c.id, c.name, c.parent_id, t.depth + 1, t.path || ' > ' || c.name
    FROM categories c
    JOIN tree t ON c.parent_id = t.id                   -- children of rows found so far
)
SELECT id, repeat('    ', depth) || name AS category, depth, path
FROM tree
ORDER BY path;
```

```text
 id |             category             | depth |                                 path
----+----------------------------------+-------+-----------------------------------------------------------------------
  1 | Electronics                      |     0 | Electronics
  3 |     Audio                        |     1 | Electronics > Audio
  2 |     Computer Accessories         |     1 | Electronics > Computer Accessories
  6 |         Keyboards                |     2 | Electronics > Computer Accessories > Keyboards
  9 |             Mechanical Keyboards |     3 | Electronics > Computer Accessories > Keyboards > Mechanical Keyboards
  7 |         Mice                     |     2 | Electronics > Computer Accessories > Mice
  4 | Furniture                        |     0 | Furniture
  8 |     Office Chairs                |     1 | Furniture > Office Chairs
  5 | Garden                           |     0 | Garden
(9 rows)
```

- `name::text` in the anchor sets the type of the `path` column. The anchor decides each column's
  type. Concatenating text produces `text`, so an anchor of `name::varchar(20)` fails with
  `recursive query "tree" column 4 has type character varying(20) in non-recursive term but type
  character varying overall` and the hint `Cast the output of the non-recursive term to the correct type.`
- Ordering by the `path` text displays the tree in a natural order. Section 7.8 shows `SEARCH`, a more
  robust way.

### Descendants (a subtree)

"All products in Electronics, including every subcategory at any depth":

```sql
WITH RECURSIVE subtree AS (
    SELECT id FROM categories WHERE name = 'Electronics'
    UNION ALL
    SELECT c.id FROM categories c JOIN subtree s ON c.parent_id = s.id
)
SELECT count(*) AS products_in_electronics
FROM products
WHERE category_id IN (SELECT id FROM subtree);
```

```text
 products_in_electronics
-------------------------
                       4
(1 row)
```

This is the query behind "show everything in this category" on any e-commerce site.

### Ancestors (a breadcrumb)

Walk **upwards** by joining on the parent instead of the child:

```sql
WITH RECURSIVE ancestors AS (
    SELECT id, name, parent_id, 0 AS level
    FROM categories WHERE name = 'Mechanical Keyboards'
    UNION ALL
    SELECT c.id, c.name, c.parent_id, a.level + 1
    FROM categories c
    JOIN ancestors a ON c.id = a.parent_id               -- the parent of the current row
)
SELECT string_agg(name, ' > ' ORDER BY level DESC) AS breadcrumb
FROM ancestors;
```

```text
                              breadcrumb
-----------------------------------------------------------------------
 Electronics > Computer Accessories > Keyboards > Mechanical Keyboards
(1 row)
```

```text
┌─────────────────┬──────────────────────┬───────────────────────────┐
│ Direction       │ Recursive join       │ Example                   │
╞═════════════════╪══════════════════════╪═══════════════════════════╡
│ Down            │ JOIN tree t ON       │ Subcategories, replies to │
│ (descendants)   │ child.parent_id =    │ a comment, an employee's  │
│                 │ t.id                 │ reports                   │
├─────────────────┼──────────────────────┼───────────────────────────┤
│ Up (ancestors)  │ JOIN tree t ON       │ Breadcrumbs, a comment's  │
│                 │ parent.id =          │ thread root, management   │
│                 │ t.parent_id          │ chain                     │
└─────────────────┴──────────────────────┴───────────────────────────┘
```

### Any self-referencing relationship works

The referral chain started by Asha:

```sql
WITH RECURSIVE chain AS (
    SELECT id, full_name, referred_by, 0 AS generation FROM customers WHERE id = 1
    UNION ALL
    SELECT c.id, c.full_name, c.referred_by, ch.generation + 1
    FROM customers c JOIN chain ch ON c.referred_by = ch.id
)
SELECT generation, full_name FROM chain ORDER BY generation, id;
```

```text
 generation | full_name
------------+------------
          0 | Asha Rao
          1 | Ben Carter
          1 | Chen Li
          2 | Dina Shah
(4 rows)
```

> 🏭 **In production:** index the parent column (`categories.parent_id`), since every iteration joins
> on it. For very large, read-heavy trees, consider the `ltree` extension (materialized paths like
> `electronics.computer_accessories.keyboards`) or a closure table; for most application trees
> (hundreds to tens of thousands of nodes), a recursive CTE over an adjacency list is fast enough.

---

## 7.8 Graphs and cycles: CYCLE and SEARCH

🟡 **Important**

Trees cannot loop back on themselves, but **graphs** can: "A follows B follows C follows A", or a
data error that makes a category its own grandparent. A naive recursive query on a cycle never stops.

```sql
CREATE TABLE links (src int, dst int);
INSERT INTO links VALUES (1, 2), (2, 3), (3, 1), (3, 4);    -- 1 -> 2 -> 3 -> 1 is a cycle
```

### Manual cycle protection: track the path

Carry an array of visited nodes and refuse to visit a node twice:

```sql
WITH RECURSIVE walk AS (
    SELECT 1 AS node, ARRAY[1] AS path
    UNION ALL
    SELECT l.dst, w.path || l.dst
    FROM links l
    JOIN walk w ON l.src = w.node
    WHERE l.dst <> ALL (w.path)                     -- not already on this path
)
SELECT node, path FROM walk;
```

```text
 node |   path
------+-----------
    1 | {1}
    2 | {1,2}
    3 | {1,2,3}
    4 | {1,2,3,4}
(4 rows)
```

### The CYCLE clause (PostgreSQL 14+)

PostgreSQL can do the bookkeeping for you:

```sql
WITH RECURSIVE walk AS (
    SELECT 1 AS node
    UNION ALL
    SELECT l.dst FROM links l JOIN walk w ON l.src = w.node
) CYCLE node SET is_cycle USING path
SELECT node, is_cycle, path FROM walk;
```

```text
 node | is_cycle |       path
------+----------+-------------------
    1 | f        | {(1)}
    2 | f        | {(1),(2)}
    3 | f        | {(1),(2),(3)}
    1 | t        | {(1),(2),(3),(1)}
    4 | f        | {(1),(2),(3),(4)}
(5 rows)
```

`CYCLE node SET is_cycle USING path` adds two columns: `is_cycle` becomes true for the row that
revisits a node (and recursion stops there), and `path` records the route. Filter with
`WHERE NOT is_cycle` to drop the looping row.

### The SEARCH clause: depth-first or breadth-first order

```sql
WITH RECURSIVE tree AS (
    SELECT id, name, parent_id FROM categories WHERE parent_id IS NULL
    UNION ALL
    SELECT c.id, c.name, c.parent_id FROM categories c JOIN tree t ON c.parent_id = t.id
) SEARCH DEPTH FIRST BY name SET ordercol
SELECT name FROM tree ORDER BY ordercol;
```

```text
         name
----------------------
 Electronics
 Audio
 Computer Accessories
 Keyboards
 Mechanical Keyboards
 Mice
 Furniture
 Office Chairs
 Garden
(9 rows)
```

`DEPTH FIRST` lists each node followed by its whole subtree (the natural order for a nested menu);
`BREADTH FIRST` lists all level-0 nodes, then all level-1 nodes, and so on. Unlike sorting by a text
path, `SEARCH` handles names containing `>` and sorts siblings by the column you choose.

---

## 7.9 Filling gaps with generate_series

🟢 **Essential** — every dashboard needs this.

Grouping only produces rows for values that **exist** (chapter 2.11). A revenue chart for August to
November would skip August entirely, because nobody ordered. Generate the full list of months, then
`LEFT JOIN` the data onto it:

```sql
WITH months AS (
    SELECT m::date AS month
    FROM generate_series('2026-08-01'::date, '2026-11-01'::date, interval '1 month') AS m
), monthly AS (
    SELECT date_trunc('month', o.placed_at)::date AS month,
           count(DISTINCT o.id)                   AS orders,
           sum(oi.quantity * oi.unit_price)       AS revenue
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status <> 'cancelled'
    GROUP BY 1
)
SELECT to_char(months.month, 'YYYY-MM') AS month,
       coalesce(monthly.orders, 0)      AS orders,
       coalesce(monthly.revenue, 0)     AS revenue
FROM months
LEFT JOIN monthly ON monthly.month = months.month
ORDER BY months.month;
```

```text
  month  | orders | revenue
---------+--------+---------
 2026-08 |      0 |       0
 2026-09 |      1 |  138.99
 2026-10 |      2 |  178.00
 2026-11 |      3 |  921.50
(4 rows)
```

August appears with zeros, so a front-end chart gets one point per month without any gap-filling code.
The same pattern works per day (`interval '1 day'`), per hour, or crossed with a list of categories
or regions (`CROSS JOIN`) to build a complete grid.

---

# Part 2 — Window functions

## 7.10 What a window function is

🟢 **Essential** — one of the most valuable SQL skills for application and analytics work.

A **window function** computes a value for **each row** using a set of related rows (its **window**),
**without collapsing** the rows the way `GROUP BY` does.

```mermaid
flowchart LR
    subgraph G["GROUP BY category"]
        g1["Audio | avg 94.00"]
        g2["Computer Accessories | avg 57.25"]
    end
    subgraph W["avg(price) OVER (PARTITION BY category)"]
        w1["Headphones | 129.00 | 94.00"]
        w2["Bluetooth Speaker | 59.00 | 94.00"]
        w3["Mechanical Keyboard | 89.99 | 57.25"]
        w4["Wireless Mouse | 24.50 | 57.25"]
    end
```

`GROUP BY` answers "what is the average per category?" (one row per category). A window function
answers "what is the average of **this product's** category, shown next to the product?" (every
product row kept).

The simplest window, `OVER ()`, is "all rows of the result":

```sql
SELECT name, price, round(avg(price) OVER (), 2) AS avg_all
FROM products
ORDER BY price DESC;
```

```text
        name         | price  | avg_all
---------------------+--------+---------
 Standing Desk       | 449.00 |  157.93
 Ergonomic Chair     | 329.00 |  157.93
 Headphones          | 129.00 |  157.93
 Mechanical Keyboard |  89.99 |  157.93
 Bluetooth Speaker   |  59.00 |  157.93
 Gift Card           |  25.00 |  157.93
 Wireless Mouse      |  24.50 |  157.93
(7 rows)
```

Seven rows in, seven rows out, each with the overall average. Without `OVER`, `avg(price)` would
collapse the result to one row.

🍃 **MongoDB comparison:** the `$setWindowFields` stage (MongoDB 5.0+) is the same idea, with
`partitionBy`, `sortBy` and `window` options.

---

## 7.11 OVER, PARTITION BY and ORDER BY

🟢 **Essential**

```sql
function_name(...) OVER (
    [ PARTITION BY expression, ... ]     -- split rows into independent groups
    [ ORDER BY expression, ... ]         -- order rows inside each group
    [ frame clause ]                     -- which rows around the current one (7.15)
)
```

### PARTITION BY: one window per group

```sql
SELECT p.name, c.name AS category, p.price,
       round(avg(p.price) OVER (PARTITION BY p.category_id), 2)           AS category_avg,
       p.price - round(avg(p.price) OVER (PARTITION BY p.category_id), 2) AS diff,
       count(*) OVER (PARTITION BY p.category_id)                         AS in_category
FROM products p
JOIN categories c ON c.id = p.category_id
ORDER BY c.name, p.price DESC;
```

```text
        name         |       category       | price  | category_avg |  diff  | in_category
---------------------+----------------------+--------+--------------+--------+-------------
 Headphones          | Audio                | 129.00 |        94.00 |  35.00 |           2
 Bluetooth Speaker   | Audio                |  59.00 |        94.00 | -35.00 |           2
 Mechanical Keyboard | Computer Accessories |  89.99 |        57.25 |  32.74 |           2
 Wireless Mouse      | Computer Accessories |  24.50 |        57.25 | -32.75 |           2
 Standing Desk       | Furniture            | 449.00 |       389.00 |  60.00 |           2
 Ergonomic Chair     | Furniture            | 329.00 |       389.00 | -60.00 |           2
(6 rows)
```

Chapter 6 solved "price compared with its category's average" with a correlated subquery; a window
function does it in one pass. `PARTITION BY` is to window functions what `GROUP BY` is to aggregates,
except the rows stay.

### Share of the total

```sql
SELECT name, price, round(100.0 * price / sum(price) OVER (), 1) AS pct_of_catalog_value
FROM products
ORDER BY price DESC;
```

```text
        name         | price  | pct_of_catalog_value
---------------------+--------+----------------------
 Standing Desk       | 449.00 |                 40.6
 Ergonomic Chair     | 329.00 |                 29.8
 Headphones          | 129.00 |                 11.7
 Mechanical Keyboard |  89.99 |                  8.1
 Bluetooth Speaker   |  59.00 |                  5.3
 Gift Card           |  25.00 |                  2.3
 Wireless Mouse      |  24.50 |                  2.2
(7 rows)
```

### ORDER BY inside OVER

`ORDER BY` inside `OVER` defines the order **within the window**. It is required by ranking functions
and by `lag`/`lead`, and it changes the meaning of aggregates: with `ORDER BY`, `sum(...) OVER` becomes
a **running total** (7.14). It is independent of the query's final `ORDER BY`, which only sorts the
output.

### Named windows: the WINDOW clause

When several functions use the same window, define it once:

```sql
SELECT ..., lag(revenue) OVER w, lead(revenue) OVER w
FROM monthly_revenue
WINDOW w AS (PARTITION BY region ORDER BY month);
```

### The window functions you will use

```text
┌───────────────────────────┬───────────────────────┬────────────────┐
│ Function                  │ Returns               │ Needs ORDER    │
│                           │                       │ BY?            │
╞═══════════════════════════╪═══════════════════════╪════════════════╡
│ row_number()              │ 1, 2, 3, ... unique   │ Yes            │
│                           │ within the partition  │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ rank()                    │ Rank with gaps after  │ Yes            │
│                           │ ties (1, 2, 2, 4)     │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ dense_rank()              │ Rank without gaps (1, │ Yes            │
│                           │ 2, 2, 3)              │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ ntile(n)                  │ Bucket number 1..n    │ Yes            │
│                           │ (quartiles, tiers)    │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ percent_rank() /          │ Relative position,    │ Yes            │
│ cume_dist()               │ 0..1                  │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ lag(x, n, default) /      │ Value from n rows     │ Yes            │
│ lead(x, n, default)       │ before / after        │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ first_value(x) /          │ Value from the first  │ Usually        │
│ last_value(x) /           │ / last / nth row of   │                │
│ nth_value(x, n)           │ the frame             │                │
├───────────────────────────┼───────────────────────┼────────────────┤
│ sum, avg, count, min, max │ Aggregate over the    │ Optional (with │
│ (any aggregate) OVER      │ window or frame       │ ORDER BY:      │
│ (...)                     │                       │ running)       │
└───────────────────────────┴───────────────────────┴────────────────┘
```

---

## 7.12 Ranking: row_number, rank, dense_rank, ntile

🟢 **Essential**

The three ranking functions differ only in how they handle **ties**:

```sql
SELECT name, price,
       row_number() OVER (ORDER BY price DESC) AS row_number,
       rank()       OVER (ORDER BY price DESC) AS rank,
       dense_rank() OVER (ORDER BY price DESC) AS dense_rank
FROM (VALUES ('A', 100), ('B', 90), ('C', 90), ('D', 80)) AS t(name, price);
```

```text
 name | price | row_number | rank | dense_rank
------+-------+------------+------+------------
 A    |   100 |          1 |    1 |          1
 B    |    90 |          2 |    2 |          2
 C    |    90 |          3 |    2 |          2
 D    |    80 |          4 |    4 |          3
(4 rows)
```

(`VALUES (...) AS t(name, price)` builds a small inline table, handy for experiments.)

```text
┌───────────────┬────────────────┬────────────┬──────────────────────┐
│ Function      │ Ties get       │ After a    │ Use for              │
│               │                │ tie        │                      │
╞═══════════════╪════════════════╪════════════╪══════════════════════╡
│ row_number()  │ Different      │ Continues  │ Pick exactly one row │
│               │ numbers        │ 3, 4       │ per group;           │
│               │ (arbitrary     │            │ deduplication;       │
│               │ between ties)  │            │ pagination numbering │
├───────────────┼────────────────┼────────────┼──────────────────────┤
│ rank()        │ The same       │ Skips (1,  │ Leaderboards ("joint │
│               │ number         │ 2, 2, 4)   │ 2nd, next is 4th")   │
├───────────────┼────────────────┼────────────┼──────────────────────┤
│ dense_rank()  │ The same       │ No gap (1, │ "Top 3 distinct      │
│               │ number         │ 2, 2, 3)   │ price levels";       │
│               │                │            │ tiering              │
└───────────────┴────────────────┴────────────┴──────────────────────┘
```

⚠️ `row_number()` between tied rows is **not deterministic**: B and C could swap between runs. Add a
unique tie-breaker (`ORDER BY price DESC, id`) whenever the choice matters.

### ntile: splitting into buckets

```sql
SELECT name, price, ntile(3) OVER (ORDER BY price DESC) AS price_tier
FROM products
ORDER BY price DESC;
```

```text
        name         | price  | price_tier
---------------------+--------+------------
 Standing Desk       | 449.00 |          1
 Ergonomic Chair     | 329.00 |          1
 Headphones          | 129.00 |          1
 Mechanical Keyboard |  89.99 |          2
 Bluetooth Speaker   |  59.00 |          2
 Gift Card           |  25.00 |          3
 Wireless Mouse      |  24.50 |          3
(7 rows)
```

7 rows into 3 buckets of 3, 2, 2. Useful for "top/middle/bottom third" and quartiles (`ntile(4)`).

---

## 7.13 Filtering on window results: top N per group and deduplication

🟢 **Essential**

### You cannot filter on a window function directly

```sql
SELECT ... FROM products p ... WHERE row_number() OVER (ORDER BY p.price) = 1;
```

```text
ERROR:  window functions are not allowed in WHERE
```

Window functions are computed **after** `WHERE`, `GROUP BY` and `HAVING` (section 7.20), so those
clauses cannot see them. Compute the window in a subquery or CTE, then filter outside. (Some databases
offer a `QUALIFY` clause for this; PostgreSQL does not.)

### Top N per group

The most expensive product in each category:

```sql
SELECT *
FROM (
    SELECT c.name AS category, p.name, p.price,
           row_number() OVER (PARTITION BY p.category_id ORDER BY p.price DESC) AS rn
    FROM products p
    JOIN categories c ON c.id = p.category_id
) ranked
WHERE rn = 1
ORDER BY category;
```

```text
       category       |        name         | price  | rn
----------------------+---------------------+--------+----
 Audio                | Headphones          | 129.00 |  1
 Computer Accessories | Mechanical Keyboard |  89.99 |  1
 Furniture            | Standing Desk       | 449.00 |  1
(3 rows)
```

`rn <= 3` gives the top 3. Use `rank()` instead of `row_number()` if tied rows should all be included.

You now know four ways to do "top N per group":

```text
┌───────────────────────┬─────────┬──────────────────────────────────┐
│ Technique             │ Chapter │ Best for                         │
╞═══════════════════════╪═════════╪══════════════════════════════════╡
│ DISTINCT ON           │ 02.9    │ N = 1, shortest syntax           │
├───────────────────────┼─────────┼──────────────────────────────────┤
│ LATERAL + ORDER BY +  │ 06.16   │ Small N per group, with an index │
│ LIMIT                 │         │ on (group, sort)                 │
├───────────────────────┼─────────┼──────────────────────────────────┤
│ row_number() in a     │ 07.13   │ Portable SQL; also returns the   │
│ subquery/CTE          │         │ rank; ties handled with rank()   │
├───────────────────────┼─────────┼──────────────────────────────────┤
│ Correlated subquery   │ 06.13   │ Simple "row with the maximum     │
│ with max()            │         │ value", ties included            │
└───────────────────────┴─────────┴──────────────────────────────────┘
```

### Deduplication

A table of sign-ups was imported twice and contains duplicates:

```sql
CREATE TABLE signups (email text, signed_up_at timestamptz, source text);
INSERT INTO signups VALUES
 ('asha@example.com', '2026-11-01 10:00+00', 'google'),
 ('asha@example.com', '2026-11-03 09:00+00', 'newsletter'),
 ('ben@example.com',  '2026-11-02 12:00+00', 'twitter'),
 ('ben@example.com',  '2026-11-02 12:00+00', 'twitter'),     -- exact duplicate
 ('chen@example.com', '2026-11-04 08:00+00', 'google');
```

Number the rows within each email, earliest first:

```sql
WITH ranked AS (
    SELECT email, signed_up_at, source,
           row_number() OVER (PARTITION BY email ORDER BY signed_up_at, source) AS rn
    FROM signups
)
SELECT email, signed_up_at, source, rn FROM ranked ORDER BY email, rn;
```

```text
      email       |      signed_up_at      |   source   | rn
------------------+------------------------+------------+----
 asha@example.com | 2026-11-01 10:00:00+00 | google     |  1
 asha@example.com | 2026-11-03 09:00:00+00 | newsletter |  2
 ben@example.com  | 2026-11-02 12:00:00+00 | twitter    |  1
 ben@example.com  | 2026-11-02 12:00:00+00 | twitter    |  2
 chen@example.com | 2026-11-04 08:00:00+00 | google     |  1
(5 rows)
```

Then delete everything with `rn > 1`. Because the two Ben rows are **identical** and the table has no
primary key, we need something to tell them apart: `ctid`, PostgreSQL's internal physical row address:

```sql
DELETE FROM signups s
USING (
    SELECT ctid, row_number() OVER (PARTITION BY email ORDER BY signed_up_at, source) AS rn
    FROM signups
) d
WHERE s.ctid = d.ctid AND d.rn > 1;
```

```text
DELETE 2
```

```sql
SELECT * FROM signups ORDER BY email;
```

```text
      email       |      signed_up_at      | source
------------------+------------------------+---------
 asha@example.com | 2026-11-01 10:00:00+00 | google
 ben@example.com  | 2026-11-02 12:00:00+00 | twitter
 chen@example.com | 2026-11-04 08:00:00+00 | google
(3 rows)
```

`ctid` is fine for a one-off cleanup in a single statement, but it changes when rows are updated, so
**never store it or use it across statements**. On tables with a primary key, use the key instead.
After cleaning, add a `UNIQUE` constraint so duplicates cannot come back (chapter 5).

---

## 7.14 Running totals and moving averages

🟢 **Essential**

Adding `ORDER BY` to an aggregate's window turns it into a **cumulative** calculation: each row sees
all earlier rows of its partition up to itself.

```sql
SELECT region, month, revenue,
       sum(revenue) OVER (PARTITION BY region ORDER BY month) AS running_total,
       round(avg(revenue) OVER (PARTITION BY region ORDER BY month
                                ROWS BETWEEN 2 PRECEDING AND CURRENT ROW), 0) AS moving_avg_3m
FROM monthly_revenue
WHERE region = 'APAC'
ORDER BY month;
```

```text
 region |   month    | revenue  | running_total | moving_avg_3m
--------+------------+----------+---------------+---------------
 APAC   | 2026-01-01 | 12000.00 |      12000.00 |         12000
 APAC   | 2026-02-01 | 13500.00 |      25500.00 |         12750
 APAC   | 2026-03-01 | 12800.00 |      38300.00 |         12767
 APAC   | 2026-04-01 | 15100.00 |      53400.00 |         13800
 APAC   | 2026-05-01 | 16900.00 |      70300.00 |         14933
 APAC   | 2026-06-01 | 16900.00 |      87200.00 |         16300
(6 rows)
```

- `running_total`: year-to-date revenue.
- `moving_avg_3m`: the average of this month and the two before it (fewer at the start), which
  smooths out spikes in charts.

`PARTITION BY region` restarts both calculations for each region.

Running percentage of the period total:

```sql
SELECT region, to_char(month, 'YYYY-MM') AS month, revenue,
       sum(revenue) OVER (PARTITION BY region ORDER BY month) AS running_total,
       round(100.0 * sum(revenue) OVER (PARTITION BY region ORDER BY month)
                   / sum(revenue) OVER (PARTITION BY region), 1) AS pct_of_half_year
FROM monthly_revenue
WHERE region = 'EMEA'
ORDER BY month;
```

```text
 region |  month  | revenue  | running_total | pct_of_half_year
--------+---------+----------+---------------+------------------
 EMEA   | 2026-01 |  9000.00 |       9000.00 |             13.6
 EMEA   | 2026-02 |  9900.00 |      18900.00 |             28.5
 EMEA   | 2026-03 | 11200.00 |      30100.00 |             45.5
 EMEA   | 2026-04 | 10400.00 |      40500.00 |             61.2
 EMEA   | 2026-05 | 12600.00 |      53100.00 |             80.2
 EMEA   | 2026-06 | 13100.00 |      66200.00 |            100.0
(6 rows)
```

The same row uses two windows: one ordered (running) and one unordered (whole partition).

---

## 7.15 Window frames: ROWS, RANGE, GROUPS

🟡 **Important** — the frame explains most "my window function gives a strange number" problems.

The **frame** is the subset of the partition that an aggregate or `first_value`/`last_value` looks at
for the current row.

```sql
OVER (
    PARTITION BY ...
    ORDER BY ...
    { ROWS | RANGE | GROUPS } BETWEEN frame_start AND frame_end
)
-- frame_start / frame_end:
--   UNBOUNDED PRECEDING | n PRECEDING | CURRENT ROW | n FOLLOWING | UNBOUNDED FOLLOWING
```

```text
┌─────────┬───────────────┬─────────────────────┬────────────────────┐
│ Frame   │ Counts        │ Example             │ Meaning            │
│ mode    │               │                     │                    │
╞═════════╪═══════════════╪═════════════════════╪════════════════════╡
│ ROWS    │ Physical rows │ ROWS BETWEEN 2      │ This row and the 2 │
│         │               │ PRECEDING AND       │ rows before it     │
│         │               │ CURRENT ROW         │                    │
├─────────┼───────────────┼─────────────────────┼────────────────────┤
│ RANGE   │ Values of the │ RANGE BETWEEN       │ All rows whose     │
│         │ ORDER BY      │ interval '7 days'   │ date is within 7   │
│         │ column        │ PRECEDING AND       │ days before this   │
│         │               │ CURRENT ROW         │ row's date         │
├─────────┼───────────────┼─────────────────────┼────────────────────┤
│ GROUPS  │ Groups of     │ GROUPS BETWEEN 1    │ This row's peer    │
│         │ tied rows     │ PRECEDING AND       │ group and the      │
│         │ (peers)       │ CURRENT ROW         │ previous one       │
└─────────┴───────────────┴─────────────────────┴────────────────────┘
```

### The default frame

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Window        │ Default frame                                      │
│ definition    │                                                    │
╞═══════════════╪════════════════════════════════════════════════════╡
│ No ORDER BY   │ The whole partition                                │
├───────────────┼────────────────────────────────────────────────────┤
│ With ORDER BY │ RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW  │
│               │ (start of partition to the current row, including  │
│               │ all its ties)                                      │
└───────────────┴────────────────────────────────────────────────────┘
```

### ⚠️ The RANGE default and ties

`RANGE` includes all **peers** (rows with the same `ORDER BY` value) of the current row. APAC had the
same revenue (16,900) in May and June:

```sql
SELECT month, revenue,
       sum(revenue) OVER (ORDER BY revenue)                          AS range_default,
       sum(revenue) OVER (ORDER BY revenue ROWS UNBOUNDED PRECEDING) AS rows_frame
FROM monthly_revenue
WHERE region = 'APAC'
ORDER BY revenue, month;
```

```text
   month    | revenue  | range_default | rows_frame
------------+----------+---------------+------------
 2026-01-01 | 12000.00 |      12000.00 |   12000.00
 2026-03-01 | 12800.00 |      24800.00 |   24800.00
 2026-02-01 | 13500.00 |      38300.00 |   38300.00
 2026-04-01 | 15100.00 |      53400.00 |   53400.00
 2026-05-01 | 16900.00 |      87200.00 |   70300.00
 2026-06-01 | 16900.00 |      87200.00 |   87200.00
(6 rows)
```

With the default `RANGE`, May already includes June (its peer), so the "running" total jumps to the
final value early. With `ROWS`, each row adds exactly one row. **For running totals over a column that
can have ties, specify `ROWS`, or make the `ORDER BY` unique** (`ORDER BY month` is unique here, which
is why 7.14 was correct).

### A centred window

```sql
SELECT region, month, revenue,
       sum(revenue) OVER (PARTITION BY region ORDER BY month
                          ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING) AS three_month_window
FROM monthly_revenue
WHERE region = 'EMEA'
ORDER BY month;
```

```text
 region |   month    | revenue  | three_month_window
--------+------------+----------+--------------------
 EMEA   | 2026-01-01 |  9000.00 |           18900.00
 EMEA   | 2026-02-01 |  9900.00 |           30100.00
 EMEA   | 2026-03-01 | 11200.00 |           31500.00
 EMEA   | 2026-04-01 | 10400.00 |           34200.00
 EMEA   | 2026-05-01 | 12600.00 |           36100.00
 EMEA   | 2026-06-01 | 13100.00 |           25700.00
(6 rows)
```

The first and last rows have only two months in their frame (there is no row before January or after
June).

### ROWS vs RANGE with time

`ROWS BETWEEN 6 PRECEDING AND CURRENT ROW` means "the last 7 **rows**", which is "the last 7 days" only
if there is exactly one row per day with **no missing days**. For a true time window over irregular
data, use `RANGE` with an interval:

```sql
sum(amount) OVER (ORDER BY created_at RANGE BETWEEN interval '7 days' PRECEDING AND CURRENT ROW)
```

or first fill the gaps with `generate_series` (7.9).

---

## 7.16 lag and lead: comparing with previous and next rows

🟢 **Essential**

`lag(x)` returns `x` from the **previous** row of the window; `lead(x)` from the **next** row. They
are the tools for period-over-period comparisons.

```sql
SELECT region, to_char(month, 'YYYY-MM') AS month, revenue,
       lag(revenue) OVER w                                                   AS prev_month,
       revenue - lag(revenue) OVER w                                         AS change,
       round(100.0 * (revenue - lag(revenue) OVER w) / lag(revenue) OVER w, 1) AS pct_change,
       lead(revenue) OVER w                                                  AS next_month
FROM monthly_revenue
WINDOW w AS (PARTITION BY region ORDER BY month)
ORDER BY region, month;
```

```text
 region |  month  | revenue  | prev_month | change  | pct_change | next_month
--------+---------+----------+------------+---------+------------+------------
 APAC   | 2026-01 | 12000.00 |     (null) |  (null) |     (null) |   13500.00
 APAC   | 2026-02 | 13500.00 |   12000.00 | 1500.00 |       12.5 |   12800.00
 APAC   | 2026-03 | 12800.00 |   13500.00 | -700.00 |       -5.2 |   15100.00
 APAC   | 2026-04 | 15100.00 |   12800.00 | 2300.00 |       18.0 |   16900.00
 APAC   | 2026-05 | 16900.00 |   15100.00 | 1800.00 |       11.9 |   16900.00
 APAC   | 2026-06 | 16900.00 |   16900.00 |    0.00 |        0.0 |     (null)
 EMEA   | 2026-01 |  9000.00 |     (null) |  (null) |     (null) |    9900.00
 EMEA   | 2026-02 |  9900.00 |    9000.00 |  900.00 |       10.0 |   11200.00
 EMEA   | 2026-03 | 11200.00 |    9900.00 | 1300.00 |       13.1 |   10400.00
 EMEA   | 2026-04 | 10400.00 |   11200.00 | -800.00 |       -7.1 |   12600.00
 EMEA   | 2026-05 | 12600.00 |   10400.00 | 2200.00 |       21.2 |   13100.00
 EMEA   | 2026-06 | 13100.00 |   12600.00 |  500.00 |        4.0 |     (null)
(12 rows)
```

- The first row of each partition has no previous row, so `lag` is NULL, and so is every calculation
  using it. Use `lag(revenue, 1, 0)` to supply a default, or leave NULL to show "no data".
- `PARTITION BY region` stops EMEA's January from comparing itself with APAC's June.
- `lag(x, 12)` compares with the same month last year (when there is one row per month).
- ⚠️ `lag` looks at the previous **row**, not the previous **month**. If a month is missing, it silently
  compares with an older one. Fill gaps first (7.9) when data can be sparse.

### Time between events

Days between each customer's orders:

```sql
SELECT c.full_name, o.id, o.placed_at::date AS placed_on,
       o.placed_at::date - lag(o.placed_at::date) OVER (PARTITION BY o.customer_id ORDER BY o.placed_at)
           AS days_since_previous
FROM orders o
JOIN customers c ON c.id = o.customer_id
ORDER BY c.id, o.placed_at;
```

```text
 full_name  | id | placed_on  | days_since_previous
------------+----+------------+---------------------
 Asha Rao   |  1 | 2026-09-05 |              (null)
 Asha Rao   |  2 | 2026-10-12 |                  37
 Asha Rao   |  7 | 2026-11-18 |                  37
 Ben Carter |  3 | 2026-11-02 |              (null)
 Ben Carter |  6 | 2026-11-04 |                   2
 Chen Li    |  4 | 2026-10-20 |              (null)
 Dina Shah  |  5 | 2026-11-25 |              (null)
(7 rows)
```

Typical uses: purchase frequency, time between status changes (from a history table like
`task_events` in chapter 4), session gaps in analytics, and detecting suspicious bursts of activity.

---

## 7.17 first_value, last_value, nth_value

🟡 **Important**

These return a value from a specific row of the **frame**, which makes the frame rules from 7.15
directly visible:

```sql
SELECT month, revenue,
       first_value(revenue) OVER (ORDER BY month) AS first_rev,
       last_value(revenue)  OVER (ORDER BY month) AS last_default,
       last_value(revenue)  OVER (ORDER BY month
                                  ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS last_full
FROM monthly_revenue
WHERE region = 'EMEA'
ORDER BY month;
```

```text
   month    | revenue  | first_rev | last_default | last_full
------------+----------+-----------+--------------+-----------
 2026-01-01 |  9000.00 |   9000.00 |      9000.00 |  13100.00
 2026-02-01 |  9900.00 |   9000.00 |      9900.00 |  13100.00
 2026-03-01 | 11200.00 |   9000.00 |     11200.00 |  13100.00
 2026-04-01 | 10400.00 |   9000.00 |     10400.00 |  13100.00
 2026-05-01 | 12600.00 |   9000.00 |     12600.00 |  13100.00
 2026-06-01 | 13100.00 |   9000.00 |     13100.00 |  13100.00
(6 rows)
```

⚠️ **`last_value` with the default frame returns the current row**, because the default frame ends at
the current row. This surprises almost everyone. For "the last value of the whole partition", either
extend the frame to `UNBOUNDED FOLLOWING`, or (simpler) use `first_value` with the opposite order:
`first_value(revenue) OVER (ORDER BY month DESC)`.

`nth_value(x, 2)` returns the second row's value (with the same frame caveat).

---

## 7.18 Percentages, percentiles and distributions

🟡 **Important**

### Relative rank within a set

```sql
SELECT name, price,
       round(percent_rank() OVER (ORDER BY price)::numeric, 2) AS pct_rank,
       round(cume_dist()    OVER (ORDER BY price)::numeric, 2) AS cume_dist
FROM products
ORDER BY price;
```

```text
        name         | price  | pct_rank | cume_dist
---------------------+--------+----------+-----------
 Wireless Mouse      |  24.50 |     0.00 |      0.14
 Gift Card           |  25.00 |     0.17 |      0.29
 Bluetooth Speaker   |  59.00 |     0.33 |      0.43
 Mechanical Keyboard |  89.99 |     0.50 |      0.57
 Headphones          | 129.00 |     0.67 |      0.71
 Ergonomic Chair     | 329.00 |     0.83 |      0.86
 Standing Desk       | 449.00 |     1.00 |      1.00
(7 rows)
```

```text
┌────────────────┬─────────────────────────┬─────────────────────────┐
│ Function       │ Formula                 │ Reads as                │
╞════════════════╪═════════════════════════╪═════════════════════════╡
│ percent_rank() │ (rank - 1) / (rows - 1) │ "Cheaper than 50% of    │
│                │                         │ the other products"     │
├────────────────┼─────────────────────────┼─────────────────────────┤
│ cume_dist()    │ rows up to and          │ "57% of products cost   │
│                │ including this one /    │ this much or less"      │
│                │ rows                    │                         │
└────────────────┴─────────────────────────┴─────────────────────────┘
```

### Percentiles (median, p95)

Percentiles are **ordered-set aggregates**, written with `WITHIN GROUP`. They collapse rows like normal
aggregates (they are not window functions):

```sql
SELECT percentile_cont(0.5)  WITHIN GROUP (ORDER BY price) AS median_price,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY price) AS p95_price
FROM products;
```

```text
 median_price |     p95_price
--------------+-------------------
        89.99 | 412.9999999999999
(1 row)
```

`percentile_cont` interpolates between values and returns `double precision`, hence the floating-point
artifact (round it for display: `round(percentile_cont(0.95) WITHIN GROUP (ORDER BY price)::numeric, 2)`);
`percentile_disc` returns an actual value from the data.
Medians and p95 latencies are often more honest than averages, which outliers distort.

### Share of a group total, with GROUP BY

See section 7.20 for combining window functions with `GROUP BY`
(`sum(...) / sum(sum(...)) OVER ()`).

---

## 7.19 Gaps and islands: finding streaks

🟡 **Important** — a classic pattern for streaks, sessions, uptime periods and consecutive bookings.

**Problem:** find each customer's runs of **consecutive** login days. Asha logged in on Nov 1, 2, 3,
then 5, 6, then 10: three streaks.

**Trick:** for consecutive dates, `login_date - row_number()` is **constant**. When a day is skipped,
the date jumps by 2 but the row number by 1, so the difference changes.

```sql
WITH numbered AS (
    SELECT customer_id, login_date,
           login_date - (row_number() OVER (PARTITION BY customer_id ORDER BY login_date))::int AS island
    FROM logins
)
SELECT customer_id, login_date, island
FROM numbered
WHERE customer_id = 1
ORDER BY login_date;
```

```text
 customer_id | login_date |   island
-------------+------------+------------
           1 | 2026-11-01 | 2026-10-31
           1 | 2026-11-02 | 2026-10-31
           1 | 2026-11-03 | 2026-10-31
           1 | 2026-11-05 | 2026-11-01
           1 | 2026-11-06 | 2026-11-01
           1 | 2026-11-10 | 2026-11-04
(6 rows)
```

The `island` value is meaningless on its own, but it is **the same for every day in a streak**. Group
by it:

```sql
WITH numbered AS (
    SELECT customer_id, login_date,
           login_date - (row_number() OVER (PARTITION BY customer_id ORDER BY login_date))::int AS island
    FROM logins
), streaks AS (
    SELECT customer_id, min(login_date) AS streak_start, max(login_date) AS streak_end, count(*) AS days
    FROM numbered
    GROUP BY customer_id, island
)
SELECT c.full_name, s.streak_start, s.streak_end, s.days
FROM streaks s
JOIN customers c ON c.id = s.customer_id
ORDER BY c.id, s.streak_start;
```

```text
 full_name  | streak_start | streak_end | days
------------+--------------+------------+------
 Asha Rao   | 2026-11-01   | 2026-11-03 |    3
 Asha Rao   | 2026-11-05   | 2026-11-06 |    2
 Asha Rao   | 2026-11-10   | 2026-11-10 |    1
 Ben Carter | 2026-11-02   | 2026-11-05 |    4
 Chen Li    | 2026-11-07   | 2026-11-07 |    1
(5 rows)
```

Requirements: one row per customer per day (the primary key guarantees it here; otherwise
`SELECT DISTINCT` first). The same idea with `lag` also works: mark a row as "new island" when it is
more than one day after the previous row, then take a running sum of those marks as the island number.
That variant handles timestamps and custom gap sizes ("a session ends after 30 minutes of inactivity").

---

## 7.20 Window functions with GROUP BY, and where they run

🟢 **Essential**

### Where window functions fit in the logical order

Extending the order from chapter 2.14:

```mermaid
flowchart LR
    A["FROM / JOIN"] --> B["WHERE"] --> C["GROUP BY"] --> D["HAVING"] --> E["Window functions"] --> F["SELECT list"] --> G["DISTINCT"] --> H["ORDER BY"] --> I["LIMIT"]
```

Consequences:

- Window functions see rows **after** `WHERE` filtered them: `WHERE category_id = 2` changes every
  ranking and total.
- They cannot be used in `WHERE`, `GROUP BY` or `HAVING` (7.13).
- They run **before** `LIMIT`: `LIMIT 10` on a ranked query still ranks all rows first, then returns 10.
- They **can** be used in `ORDER BY`.

### Window functions over grouped results

After `GROUP BY`, each group is one row, and window functions operate on those rows. You can even put
an aggregate **inside** a window function:

```sql
SELECT c.full_name,
       sum(oi.quantity * oi.unit_price) AS spent,
       rank() OVER (ORDER BY sum(oi.quantity * oi.unit_price) DESC) AS spend_rank,
       round(100.0 * sum(oi.quantity * oi.unit_price)
                   / sum(sum(oi.quantity * oi.unit_price)) OVER (), 1) AS pct_of_total
FROM customers c
JOIN orders o       ON o.customer_id = c.id
JOIN order_items oi ON oi.order_id = o.id
WHERE o.status <> 'cancelled'
GROUP BY c.id, c.full_name
ORDER BY spend_rank;
```

```text
 full_name  | spent  | spend_rank | pct_of_total
------------+--------+------------+--------------
 Ben Carter | 473.50 |          1 |         38.2
 Asha Rao   | 386.99 |          2 |         31.2
 Dina Shah  | 329.00 |          3 |         26.6
 Chen Li    |  49.00 |          4 |          4.0
(4 rows)
```

`sum(sum(...)) OVER ()` reads as: "the inner `sum` is the `GROUP BY` aggregate per customer; the outer
`sum ... OVER ()` adds those per-customer sums across all result rows". It is correct, but a CTE that
groups first and applies window functions second is easier to read (see exercise task 2).

### GROUP BY vs window functions

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ Question                         │ Use                             │
╞══════════════════════════════════╪═════════════════════════════════╡
│ One row per group with totals    │ GROUP BY                        │
├──────────────────────────────────┼─────────────────────────────────┤
│ Every row, plus its group's      │ Window function with PARTITION  │
│ total/average/rank               │ BY                              │
├──────────────────────────────────┼─────────────────────────────────┤
│ Running total, moving average,   │ Aggregate OVER (ORDER BY ...)   │
│ cumulative share                 │                                 │
├──────────────────────────────────┼─────────────────────────────────┤
│ Compare a row with the           │ lag / lead                      │
│ previous/next row                │                                 │
├──────────────────────────────────┼─────────────────────────────────┤
│ Keep only the top N rows per     │ row_number() / rank() in a CTE, │
│ group                            │ then filter                     │
├──────────────────────────────────┼─────────────────────────────────┤
│ Totals per group, then rank the  │ GROUP BY, then a window         │
│ groups                           │ function over the grouped rows  │
└──────────────────────────────────┴─────────────────────────────────┘
```

---

## 7.21 Performance notes

🟡 **Important**

- **Window functions sort.** Each distinct `PARTITION BY ... ORDER BY` combination needs the rows in
  that order. An index matching `(partition_columns, order_columns)` can supply the order without a
  sort; otherwise PostgreSQL sorts in memory (`work_mem`) or on disk for large sets. Several functions
  sharing the same window (use a `WINDOW` clause) share one sort.
- **Filter before the window.** Conditions in `WHERE` reduce the rows that must be sorted and ranked.
  A filter on the window result (`WHERE rn = 1` in an outer query) runs after all rows are ranked.
- **Top-N per group on huge tables:** `LATERAL` with an index (chapter 6.16) reads only N rows per
  group, while `row_number()` ranks every row. For "top 3 posts for each of 20 users", `LATERAL`
  usually wins; for "rank all 2 million rows", window functions are the right tool.
- **Recursive CTEs** need an index on the join column (`parent_id`) and a depth limit or cycle check on
  user-controlled data.
- **Large CTEs referenced several times** are materialized in memory (and spill to disk if they exceed
  `work_mem`). Check with `EXPLAIN (ANALYZE)` (chapter 12).

---

## Common mistakes

```text
┌──────────────────────┬───────────────────┬─────────────────────────┐
│ Mistake              │ Symptom           │ Fix                     │
╞══════════════════════╪═══════════════════╪═════════════════════════╡
│ Assuming CTEs are    │ Rewriting         │ On 12+, single-use CTEs │
│ always an            │ readable CTEs     │ are inlined; check      │
│ optimization fence   │ into nested       │ EXPLAIN if in doubt     │
│ (pre-12 advice)      │ subqueries for no │                         │
│                      │ gain              │                         │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ LIKE source          │ cannot insert a   │ LIKE source (without    │
│ INCLUDING ALL for    │ non-DEFAULT value │ INCLUDING IDENTITY), or │
│ archive tables       │ into column "id"  │ OVERRIDING SYSTEM VALUE │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ Expecting a sibling  │ Missing rows      │ Pass data with          │
│ CTE to see rows      │                   │ RETURNING; all parts    │
│ inserted by another  │                   │ share one snapshot      │
│ CTE                  │                   │                         │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ Recursive CTE        │ Query never ends  │ Depth limit, CYCLE      │
│ without a stop       │                   │ clause or path array,   │
│ condition or cycle   │                   │ statement_timeout       │
│ check                │                   │                         │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ Anchor column type   │ recursive query   │ Cast in the anchor:     │
│ differs from         │ column has type   │ name::text              │
│ recursive part (e.g. │ ... error         │                         │
│ varchar vs text)     │                   │                         │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ Filtering on a       │ window functions  │ Compute in a            │
│ window function in   │ are not allowed   │ CTE/subquery, filter    │
│ WHERE                │ in WHERE          │ outside                 │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ row_number() without │ Different rows    │ Add the primary key to  │
│ a unique tie-breaker │ chosen on each    │ ORDER BY                │
│                      │ run               │                         │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ Default RANGE frame  │ Running totals    │ ROWS BETWEEN UNBOUNDED  │
│ with tied ORDER BY   │ jump early        │ PRECEDING AND CURRENT   │
│ values               │                   │ ROW, or a unique ORDER  │
│                      │                   │ BY                      │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ last_value with the  │ Returns the       │ Frame to UNBOUNDED      │
│ default frame        │ current row's     │ FOLLOWING, or           │
│                      │ value             │ first_value with        │
│                      │                   │ reverse order           │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ lag over sparse data │ Compares with the │ Fill gaps with          │
│                      │ wrong period      │ generate_series first   │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ Forgetting PARTITION │ Rankings or lag   │ Partition by the group  │
│ BY                   │ cross group       │ column                  │
│                      │ boundaries        │                         │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ Charts missing empty │ Gaps in           │ generate_series + LEFT  │
│ periods              │ dashboards        │ JOIN                    │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ ctid used beyond a   │ Wrong rows        │ Use primary keys; ctid  │
│ single statement     │ deleted after     │ only for one-off        │
│                      │ updates           │ cleanups                │
└──────────────────────┴───────────────────┴─────────────────────────┘
```

---

## Best practices

1. **Use CTEs to name each step** of a complex query, each with a clear grain (one row per order, per
   customer...).
2. **Debug CTE chains step by step** by selecting from each CTE on its own.
3. **Use data-modifying CTEs** for short atomic chains (insert parent + children, move to archive).
4. **Every recursive CTE gets a stop condition**, and on user-controlled data a depth limit or `CYCLE`.
5. **Index the parent column** of every tree you query recursively.
6. **Fill time gaps with `generate_series`** before charting or using `lag`.
7. **Always `PARTITION BY` the group** you mean, and order windows by a **unique** key.
8. **Specify the frame** explicitly when ties are possible or when using `last_value`.
9. **Use `WINDOW w AS (...)`** when several functions share a window.
10. **Filter top-N in an outer query**; choose `rank()` vs `row_number()` deliberately for ties.
11. **Prefer `LATERAL` for small top-N per group** on large tables; window functions for ranking
    everything.
12. **After deduplicating, add a constraint** so duplicates cannot return.

---

## Key takeaways

- A CTE (`WITH name AS (...)`) is a named subquery for one statement: readable, reusable, debuggable.
- Since PostgreSQL 12, single-use CTEs are **inlined**; multi-use ones are materialized. `MATERIALIZED`
  / `NOT MATERIALIZED` override this.
- Data-modifying CTEs chain `INSERT`/`UPDATE`/`DELETE ... RETURNING` atomically in one statement; all
  parts see the same snapshot.
- `WITH RECURSIVE` = anchor `UNION ALL` recursive part; each iteration sees only the previous
  iteration's rows; it stops when no new rows appear.
- Recursive CTEs walk trees **down** (descendants) or **up** (ancestors); `CYCLE` and `SEARCH`
  (PostgreSQL 14+) handle cycles and ordering.
- `generate_series` + `LEFT JOIN` produces complete time series with zeros.
- Window functions compute per-row values over related rows **without collapsing** them;
  `PARTITION BY` = groups, `ORDER BY` = order within the window, frame = which rows.
- `row_number` (unique), `rank` (gaps after ties), `dense_rank` (no gaps), `ntile` (buckets).
- Window results cannot be filtered in `WHERE`: rank in a CTE, filter outside (top N, deduplication).
- `sum(...) OVER (ORDER BY ...)` = running total; `ROWS BETWEEN n PRECEDING AND CURRENT ROW` = moving
  window.
- The default frame with `ORDER BY` is `RANGE ... CURRENT ROW`: ties are included, and `last_value`
  returns the current row.
- `lag` / `lead` compare with previous / next rows (period-over-period, time between events).
- Gaps and islands: `date - row_number()` is constant within a streak.
- Window functions run after `WHERE`/`GROUP BY`/`HAVING`, before `ORDER BY`/`LIMIT`, and can wrap
  aggregates (`sum(sum(x)) OVER ()`).

---

## Practical exercise

Use the shop database with the chapter 7 extras loaded (section 7.1).

1. For each **top-level** category: how many categories are in its subtree (including itself) and how
   many products are in that subtree.
2. Rank customers by lifetime value (non-cancelled orders) with `dense_rank`, showing each customer's
   share of revenue and the **cumulative** share (as in a Pareto chart).
3. For each non-cancelled order: the customer, the order's sequence number for that customer (1st, 2nd,
   ...), the customer's first order date, and the days since their previous order.
4. The best revenue month of each region, with its month-over-month growth. How does your query handle
   ties?
5. EMEA's running total and the running percentage of its half-year revenue.
6. Each customer's **longest** login streak and the day it started.
7. For each product with a category: the next more expensive product in the same category, and the
   price gap.
8. **Stretch:** write a single statement that inserts a new category "Gaming Keyboards" under
   "Keyboards" and returns its full breadcrumb path.

<details>
<summary><strong>Show solutions</strong></summary>

**1.** Carry the root's id through the recursion, then group by it.

```sql
WITH RECURSIVE tree AS (
    SELECT id AS root_id, id FROM categories WHERE parent_id IS NULL
    UNION ALL
    SELECT t.root_id, c.id FROM categories c JOIN tree t ON c.parent_id = t.id
)
SELECT r.name AS top_category,
       count(DISTINCT t.id) AS categories_in_subtree,
       count(p.id)          AS products
FROM tree t
JOIN categories r     ON r.id = t.root_id
LEFT JOIN products p  ON p.category_id = t.id
GROUP BY r.id, r.name
ORDER BY r.id;
```

```text
 top_category | categories_in_subtree | products
--------------+-----------------------+----------
 Electronics  |                     6 |        4
 Furniture    |                     2 |        2
 Garden       |                     1 |        0
(3 rows)
```

`count(DISTINCT t.id)` is needed because the LEFT JOIN repeats a category once per product.

**2.** Group in a CTE, then apply window functions.

```sql
WITH lifetime AS (
    SELECT o.customer_id, sum(oi.quantity * oi.unit_price) AS spent
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status <> 'cancelled'
    GROUP BY o.customer_id
)
SELECT c.full_name, l.spent,
       dense_rank() OVER (ORDER BY l.spent DESC) AS rank,
       round(100.0 * l.spent / sum(l.spent) OVER (), 1) AS pct_of_revenue,
       round(100.0 * sum(l.spent) OVER (ORDER BY l.spent DESC) / sum(l.spent) OVER (), 1) AS cumulative_pct
FROM lifetime l
JOIN customers c ON c.id = l.customer_id
ORDER BY rank;
```

```text
 full_name  | spent  | rank | pct_of_revenue | cumulative_pct
------------+--------+------+----------------+----------------
 Ben Carter | 473.50 |    1 |           38.2 |           38.2
 Asha Rao   | 386.99 |    2 |           31.2 |           69.5
 Dina Shah  | 329.00 |    3 |           26.6 |           96.0
 Chen Li    |  49.00 |    4 |            4.0 |          100.0
(4 rows)
```

Two customers produce almost 70% of revenue. (If two customers had the same `spent`, the default RANGE
frame would give both the same cumulative percentage; add a tie-breaker or a `ROWS` frame if that
matters.)

**3.** One named window, three functions.

```sql
SELECT c.full_name, o.id AS order_id, o.placed_at::date AS placed_on,
       row_number() OVER w                               AS order_number,
       first_value(o.placed_at::date) OVER w             AS first_order_on,
       o.placed_at::date - lag(o.placed_at::date) OVER w AS days_since_previous
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.status <> 'cancelled'
WINDOW w AS (PARTITION BY o.customer_id ORDER BY o.placed_at)
ORDER BY c.id, o.placed_at;
```

```text
 full_name  | order_id | placed_on  | order_number | first_order_on | days_since_previous
------------+----------+------------+--------------+----------------+---------------------
 Asha Rao   |        1 | 2026-09-05 |            1 | 2026-09-05     |              (null)
 Asha Rao   |        2 | 2026-10-12 |            2 | 2026-09-05     |                  37
 Asha Rao   |        7 | 2026-11-18 |            3 | 2026-09-05     |                  37
 Ben Carter |        3 | 2026-11-02 |            1 | 2026-11-02     |              (null)
 Chen Li    |        4 | 2026-10-20 |            1 | 2026-10-20     |              (null)
 Dina Shah  |        5 | 2026-11-25 |            1 | 2026-11-25     |              (null)
(6 rows)
```

`first_value` works with the default frame because the first row is always inside it.

**4.** Compute growth and rank in a CTE; filter outside.

```sql
WITH growth AS (
    SELECT region, month, revenue,
           round(100.0 * (revenue - lag(revenue) OVER w) / lag(revenue) OVER w, 1) AS mom_pct,
           rank() OVER (PARTITION BY region ORDER BY revenue DESC) AS revenue_rank
    FROM monthly_revenue
    WINDOW w AS (PARTITION BY region ORDER BY month)
)
SELECT region, to_char(month, 'YYYY-MM') AS month, revenue, mom_pct
FROM growth
WHERE revenue_rank = 1
ORDER BY region, month;
```

```text
 region |  month  | revenue  | mom_pct
--------+---------+----------+---------
 APAC   | 2026-05 | 16900.00 |    11.9
 APAC   | 2026-06 | 16900.00 |     0.0
 EMEA   | 2026-06 | 13100.00 |     4.0
(3 rows)
```

APAC has a **tie**: May and June both earned 16,900. `rank()` returns both. Use `row_number()` with a
tie-breaker (`ORDER BY revenue DESC, month`) if you need exactly one row per region. Note that
`mom_pct` must be computed **before** filtering: in the outer query, `lag` would only see the filtered
rows.

**5.**

```sql
SELECT region, to_char(month, 'YYYY-MM') AS month, revenue,
       sum(revenue) OVER (PARTITION BY region ORDER BY month) AS running_total,
       round(100.0 * sum(revenue) OVER (PARTITION BY region ORDER BY month)
                   / sum(revenue) OVER (PARTITION BY region), 1) AS pct_of_half_year
FROM monthly_revenue
WHERE region = 'EMEA'
ORDER BY month;
```

```text
 region |  month  | revenue  | running_total | pct_of_half_year
--------+---------+----------+---------------+------------------
 EMEA   | 2026-01 |  9000.00 |       9000.00 |             13.6
 EMEA   | 2026-02 |  9900.00 |      18900.00 |             28.5
 EMEA   | 2026-03 | 11200.00 |      30100.00 |             45.5
 EMEA   | 2026-04 | 10400.00 |      40500.00 |             61.2
 EMEA   | 2026-05 | 12600.00 |      53100.00 |             80.2
 EMEA   | 2026-06 | 13100.00 |      66200.00 |            100.0
(6 rows)
```

**6.** Gaps and islands, then top 1 per customer.

```sql
WITH numbered AS (
    SELECT customer_id, login_date,
           login_date - (row_number() OVER (PARTITION BY customer_id ORDER BY login_date))::int AS island
    FROM logins
), streaks AS (
    SELECT customer_id, min(login_date) AS streak_start, count(*) AS days
    FROM numbered
    GROUP BY customer_id, island
), ranked AS (
    SELECT *, row_number() OVER (PARTITION BY customer_id ORDER BY days DESC, streak_start) AS rn
    FROM streaks
)
SELECT c.full_name, r.days AS longest_streak, r.streak_start
FROM ranked r
JOIN customers c ON c.id = r.customer_id
WHERE r.rn = 1
ORDER BY r.days DESC, c.id;
```

```text
 full_name  | longest_streak | streak_start
------------+----------------+--------------
 Ben Carter |              4 | 2026-11-02
 Asha Rao   |              3 | 2026-11-01
 Chen Li    |              1 | 2026-11-07
(3 rows)
```

Three CTEs, three grains: one row per login, per streak, per ranked streak.

**7.** `lead` within each category, ordered by price.

```sql
SELECT c.name AS category, p.name, p.price,
       lead(p.name)  OVER w           AS next_up,
       lead(p.price) OVER w - p.price AS price_gap
FROM products p
JOIN categories c ON c.id = p.category_id
WINDOW w AS (PARTITION BY p.category_id ORDER BY p.price)
ORDER BY c.name, p.price;
```

```text
       category       |        name         | price  |       next_up       | price_gap
----------------------+---------------------+--------+---------------------+-----------
 Audio                | Bluetooth Speaker   |  59.00 | Headphones          |     70.00
 Audio                | Headphones          | 129.00 | (null)              |    (null)
 Computer Accessories | Wireless Mouse      |  24.50 | Mechanical Keyboard |     65.49
 Computer Accessories | Mechanical Keyboard |  89.99 | (null)              |    (null)
 Furniture            | Ergonomic Chair     | 329.00 | Standing Desk       |    120.00
 Furniture            | Standing Desk       | 449.00 | (null)              |    (null)
(6 rows)
```

**8. Stretch.** `RECURSIVE` must come right after `WITH` and applies to the whole list, even when the
first CTE is not recursive:

```sql
WITH RECURSIVE new_cat AS (
    INSERT INTO categories (name, parent_id)
    SELECT 'Gaming Keyboards', id FROM categories WHERE name = 'Keyboards'
    RETURNING id, name, parent_id
), ancestors AS (
    SELECT c.id, c.name, c.parent_id, 1 AS level
    FROM categories c JOIN new_cat n ON c.id = n.parent_id
    UNION ALL
    SELECT c.id, c.name, c.parent_id, a.level + 1
    FROM categories c JOIN ancestors a ON c.id = a.parent_id
)
SELECT (SELECT string_agg(name, ' > ' ORDER BY level DESC) FROM ancestors)
       || ' > ' || (SELECT name FROM new_cat) AS breadcrumb;
```

```text
                            breadcrumb
-------------------------------------------------------------------
 Electronics > Computer Accessories > Keyboards > Gaming Keyboards
(1 row)
```

The new row is invisible to the `categories` scans in the same statement (one snapshot), so the
recursion starts from the **existing** parent, using the `parent_id` that `RETURNING` passed along.

</details>

---

## Related files

- Previous: [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md)
- Next: [08-Indexes.md](08-Indexes.md)
- Derived tables and LATERAL (alternatives to many patterns here): [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md)
- Tree design (adjacency list, ltree, closure tables): [04-Database-Design.md § 4.10](04-Database-Design.md#410-modelling-patterns-for-real-applications)
- Indexes that remove sorts for window functions: [08-Indexes.md](08-Indexes.md)
- Views and materialized views for reusable reports: [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)
- EXPLAIN for CTEs and window functions: [12-Query-Optimization.md](12-Query-Optimization.md)

**Sources**

- WITH queries (CTEs, recursive, MATERIALIZED, data-modifying, SEARCH, CYCLE) — <https://www.postgresql.org/docs/17/queries-with.html>
- Window functions tutorial — <https://www.postgresql.org/docs/17/tutorial-window.html>
- Window function calls and frame clauses — <https://www.postgresql.org/docs/17/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS>
- Window functions reference — <https://www.postgresql.org/docs/17/functions-window.html>
- Ordered-set aggregates (percentile_cont, percentile_disc) — <https://www.postgresql.org/docs/17/functions-aggregate.html#FUNCTIONS-ORDEREDSET-TABLE>
- Set-returning functions (generate_series) — <https://www.postgresql.org/docs/17/functions-srf.html>
- MongoDB `$setWindowFields`, for comparison — <https://www.mongodb.com/docs/manual/reference/operator/aggregation/setWindowFields/>
