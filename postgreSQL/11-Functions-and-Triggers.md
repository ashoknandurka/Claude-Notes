# Chapter 11 — Views, Functions, Procedures and Triggers

> **Goal of this chapter:** learn the tools for putting logic *inside* PostgreSQL, and the judgement
> to know when you should. You will build views (and secure them), materialized views for fast
> reports, SQL and PL/pgSQL functions with proper error handling, procedures that commit in batches,
> and triggers for `updated_at`, audit logs, counters, cross-row rules and real-time notifications.
> Every behaviour was tested, including the race condition that breaks a "max members" trigger and
> what triggers really cost on bulk inserts.
>
> **Prerequisites:** [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md),
> [07-CTEs-and-Window-Functions.md](07-CTEs-and-Window-Functions.md),
> [09-Transactions.md](09-Transactions.md).
> **Next:** [12-Query-Optimization.md](12-Query-Optimization.md)

---

## Table of contents

- [11.1 Setup](#111-setup)

**Part 1 — Views**
- [11.2 Views](#112-views)
- [11.3 Updatable views and WITH CHECK OPTION](#113-updatable-views-and-with-check-option)
- [11.4 Views as a security layer](#114-views-as-a-security-layer)
- [11.5 Views, dependencies and migrations](#115-views-dependencies-and-migrations)
- [11.6 Materialized views](#116-materialized-views)

**Part 2 — Functions and procedures**
- [11.7 Should logic live in the database?](#117-should-logic-live-in-the-database)
- [11.8 SQL functions](#118-sql-functions)
- [11.9 PL/pgSQL fundamentals](#119-plpgsql-fundamentals)
- [11.10 Raising and handling errors](#1110-raising-and-handling-errors)
- [11.11 Function options: volatility, STRICT, SECURITY DEFINER](#1111-function-options-volatility-strict-security-definer)
- [11.12 Procedures and transaction control](#1112-procedures-and-transaction-control)
- [11.13 Managing and calling functions](#1113-managing-and-calling-functions)

**Part 3 — Triggers**
- [11.14 Trigger fundamentals](#1114-trigger-fundamentals)
- [11.15 Pattern: updated_at](#1115-pattern-updated_at)
- [11.16 Pattern: audit log](#1116-pattern-audit-log)
- [11.17 Pattern: maintaining a counter (and cascading triggers)](#1117-pattern-maintaining-a-counter-and-cascading-triggers)
- [11.18 Pattern: cross-row rules, and the race condition](#1118-pattern-cross-row-rules-and-the-race-condition)
- [11.19 Statement-level triggers and transition tables](#1119-statement-level-triggers-and-transition-tables)
- [11.20 LISTEN / NOTIFY: pushing events to Node.js](#1120-listen--notify-pushing-events-to-nodejs)
- [11.21 Managing triggers](#1121-managing-triggers)
- [11.22 What triggers cost](#1122-what-triggers-cost)
- [11.23 Where should each rule live?](#1123-where-should-each-rule-live)

**Wrap-up**
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 11.1 Setup

🟢 **Essential**

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/11-functions.sql   # load / reset
docker exec -it pg-learn psql -U dev -d shopfn
```

Script: [sql/11-functions.sql](sql/11-functions.sql). The tables start **without** views, functions or
triggers; this chapter adds them one at a time. Reload to start again.

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Table                         │ Used for                           │
╞═══════════════════════════════╪════════════════════════════════════╡
│ customers, products, orders,  │ Views, materialized views,         │
│ order_items                   │ functions (place an order, cancel  │
│                               │ an order)                          │
├───────────────────────────────┼────────────────────────────────────┤
│ reviews +                     │ A counter maintained by a trigger  │
│ products.review_count         │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ teams (max_members) +         │ A cross-row rule enforced by a     │
│ team_members                  │ trigger                            │
├───────────────────────────────┼────────────────────────────────────┤
│ categories (parent_id)        │ Preventing cycles in a tree        │
├───────────────────────────────┼────────────────────────────────────┤
│ audit_log                     │ Audit triggers                     │
└───────────────────────────────┴────────────────────────────────────┘
```

All tables except `order_items`, `team_members` and `audit_log` have `updated_at` columns waiting for a
trigger.

---

# Part 1 — Views

## 11.2 Views

🟢 **Essential**

A **view** is a **named, stored query**. It holds no data: every time you select from it, PostgreSQL
runs the underlying query.

```sql
CREATE VIEW order_summaries AS
SELECT o.id AS order_id, c.full_name AS customer, o.status, o.placed_at,
       count(oi.product_id)                          AS line_count,
       coalesce(sum(oi.quantity * oi.unit_price), 0) AS total
FROM orders o
JOIN customers c ON c.id = o.customer_id
LEFT JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id, c.full_name;

SELECT * FROM order_summaries WHERE status <> 'cancelled' ORDER BY order_id;
```

```text
 order_id |  customer  | status  |       placed_at        | line_count | total
----------+------------+---------+------------------------+------------+--------
        1 | Asha Rao   | shipped | 2026-10-05 10:00:00+00 |          2 | 138.99
        2 | Asha Rao   | paid    | 2026-11-12 18:30:00+00 |          1 | 279.00
        3 | Ben Carter | shipped | 2026-11-02 09:00:00+00 |          2 | 473.50
        5 | Dina Shah  | pending | 2026-11-25 20:00:00+00 |          1 | 558.00
(4 rows)
```

Every query that needs "an order with its customer and total" can now use one name instead of repeating
the join and the aggregation. `\d+ order_summaries` shows the columns and the stored definition.

### Views cost nothing extra

PostgreSQL **expands the view into your query** before planning, so conditions you add reach the
underlying tables and their indexes:

```sql
EXPLAIN (COSTS OFF) SELECT * FROM order_summaries WHERE order_id = 2;
```

```text
 GroupAggregate
   Group Key: c.full_name
   ->  Sort
         Sort Key: c.full_name
         ->  Nested Loop Left Join
               ->  Nested Loop
                     ->  Index Scan using orders_pkey on orders o
                           Index Cond: (id = 2)
                     ->  Index Scan using customers_pkey on customers c
                           Index Cond: (id = o.customer_id)
               ->  Bitmap Heap Scan on order_items oi
                     Recheck Cond: (order_id = 2)
                     ->  Bitmap Index Scan on order_items_pkey
                           Index Cond: (order_id = 2)
```

The filter `order_id = 2` was pushed into the scan of `orders` (`Index Cond: (id = 2)`); the view did
not compute all orders first.

### Why use views

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Use                     │ Example                                  │
╞═════════════════════════╪══════════════════════════════════════════╡
│ Reuse a complex query   │ order_summaries, customer_lifetime_value │
├─────────────────────────┼──────────────────────────────────────────┤
│ Give a stable interface │ Rename a column in the table, keep the   │
│ while tables change     │ old name in the view                     │
├─────────────────────────┼──────────────────────────────────────────┤
│ Hide columns or rows    │ A directory view without emails (11.4)   │
├─────────────────────────┼──────────────────────────────────────────┤
│ Encode business         │ active_customers, overdue_invoices: one  │
│ definitions once        │ agreed definition for every report       │
├─────────────────────────┼──────────────────────────────────────────┤
│ Simplify ORMs and BI    │ Map a read-only model to a view          │
│ tools                   │                                          │
└─────────────────────────┴──────────────────────────────────────────┘
```

🍃 **MongoDB comparison:** MongoDB views (`db.createView`) are also stored aggregation pipelines,
computed on read. PostgreSQL views are full SQL, can be joined like tables, and can even be written
through (11.3).

### Caveats

- Views over views over views make plans hard to read and slow to change. Keep the stack shallow.
- A view with `GROUP BY` or `DISTINCT` must compute its groups before an outer filter on an aggregated
  column can apply. Filters on the grouping key (`order_id` above) are pushed down; filters on `total`
  are not.
- `ORDER BY` inside a view is not guaranteed to survive in the outer query. Sort in the outer query.

---

## 11.3 Updatable views and WITH CHECK OPTION

🟡 **Important**

A simple view over **one table** (no aggregates, `DISTINCT`, `GROUP BY`, set operations or window
functions) is **automatically updatable**: `INSERT`, `UPDATE` and `DELETE` on the view change the table.

```sql
CREATE VIEW active_customers AS
SELECT id, email, full_name, country, is_active FROM customers WHERE is_active;

UPDATE active_customers SET country = 'Canada' WHERE id = 2 RETURNING id, full_name, country;
```

```text
 id | full_name  | country
----+------------+---------
  2 | Ben Carter | Canada
(1 row)
```

### ⚠️ Rows can disappear through the view

```sql
INSERT INTO active_customers (email, full_name, country, is_active)
VALUES ('eve@example.com', 'Eve', 'UK', false);              -- INSERT 0 1

SELECT count(*) FROM active_customers WHERE email = 'eve@example.com';     -- 0
```

The row was inserted into `customers`, but it does not satisfy the view's `WHERE`, so the view cannot see
the row it just created. `WITH CHECK OPTION` rejects such writes:

```sql
CREATE OR REPLACE VIEW active_customers AS
SELECT id, email, full_name, country, is_active FROM customers WHERE is_active
WITH CHECK OPTION;

INSERT INTO active_customers (email, full_name, country, is_active)
VALUES ('fay@example.com', 'Fay', 'UK', false);
```

```text
ERROR:  new row violates check option for view "active_customers"
DETAIL:  Failing row contains (6, fay@example.com, Fay, UK, f, 2026-11-29 14:55:03.215764+00, 2026-11-29 14:55:03.215764+00).
```

Use `WITH CHECK OPTION` on every view you allow writes through, especially row-filtering views used for
multi-tenancy or permissions.

### Views that are not automatically updatable

```sql
UPDATE order_summaries SET status = 'paid' WHERE order_id = 5;
```

```text
ERROR:  cannot update view "order_summaries"
DETAIL:  Views containing GROUP BY are not automatically updatable.
HINT:  To enable updating the view, provide an INSTEAD OF UPDATE trigger or an unconditional ON UPDATE DO INSTEAD rule.
```

A join view hits the same wall (`Views that do not select from a single table or view are not
automatically updatable`). An **INSTEAD OF trigger** tells PostgreSQL what an update of the view means:

```sql
CREATE VIEW order_status_view AS
SELECT o.id AS order_id, c.email AS customer_email, o.status
FROM orders o JOIN customers c ON c.id = o.customer_id;

CREATE FUNCTION order_status_view_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE orders SET status = NEW.status WHERE id = OLD.order_id;
    RETURN NEW;
END $$;

CREATE TRIGGER order_status_view_update
    INSTEAD OF UPDATE ON order_status_view
    FOR EACH ROW EXECUTE FUNCTION order_status_view_update();

UPDATE order_status_view SET status = 'cancelled' WHERE order_id = 5 RETURNING *;
```

```text
 order_id |  customer_email  |  status
----------+------------------+-----------
        5 | dina@example.com | cancelled
(1 row)
```

Writable complex views are rare in application code; it is usually clearer to update the base tables.
INSTEAD OF triggers are most useful when you replace a table with a view during a migration and old code
must keep working.

---

## 11.4 Views as a security layer

🟡 **Important** (roles and permissions in depth: chapter 15)

A view can expose **some columns and rows** of a table to a role that cannot read the table itself.

```sql
CREATE ROLE support_agent LOGIN PASSWORD 'x';
CREATE VIEW customer_directory AS SELECT id, full_name, country FROM customers;    -- no email
GRANT SELECT ON customer_directory TO support_agent;

SET ROLE support_agent;                                   -- act as that role
SELECT * FROM customer_directory ORDER BY id LIMIT 2;
```

```text
 id | full_name  | country
----+------------+---------
  1 | Asha Rao   | India
  2 | Ben Carter | Canada
(2 rows)
```

```sql
SELECT email FROM customers LIMIT 1;
```

```text
ERROR:  permission denied for table customers
```

By default a view accesses its tables **with the permissions of the view's owner**, so the support role
can use the view without any right on `customers`.

### security_invoker (PostgreSQL 15+)

With `security_invoker = true`, the view checks the **caller's** permissions on the underlying tables
instead:

```sql
CREATE VIEW customer_directory_invoker WITH (security_invoker = true) AS
SELECT id, full_name, country FROM customers;
GRANT SELECT ON customer_directory_invoker TO support_agent;

SET ROLE support_agent;
SELECT * FROM customer_directory_invoker LIMIT 1;
```

```text
ERROR:  permission denied for table customers
```

```text
┌────────────────────┬─────────────────────┬─────────────────────────┐
│ Mode               │ Permissions checked │ Use when                │
│                    │ on base tables      │                         │
╞════════════════════╪═════════════════════╪═════════════════════════╡
│ Default (owner)    │ The view owner's    │ The view IS the access  │
│                    │                     │ boundary: expose a safe │
│                    │                     │ subset to roles without │
│                    │                     │ table access            │
├────────────────────┼─────────────────────┼─────────────────────────┤
│ security_invoker = │ The caller's (and   │ The view is only a      │
│ true               │ row-level security  │ convenience; table      │
│                    │ policies of the     │ permissions and RLS (ch │
│                    │ caller apply)       │ 15) must still apply    │
└────────────────────┴─────────────────────┴─────────────────────────┘
```

> ⚠️ For row-filtering views meant as a security boundary (for example `WHERE tenant_id = ...`), also set
> `security_barrier`, which stops the planner from evaluating user-supplied functions in `WHERE` before the
> view's own filter (a leak path for hidden rows). For real multi-tenant isolation, prefer **row-level
> security** (chapter 15).

Roles are **cluster-wide**: a role created in one database exists in all of them (which is why reloading
this chapter's database later reports `role "support_agent" already exists`).

---

## 11.5 Views, dependencies and migrations

🟡 **Important**

PostgreSQL tracks which columns each view uses and **protects them**:

```sql
ALTER TABLE customers DROP COLUMN full_name;
```

```text
ERROR:  cannot drop column full_name of table customers because other objects depend on it
DETAIL:  view order_summaries depends on column full_name of table customers
HINT:  Use DROP ... CASCADE to drop the dependent objects too.
```

```sql
ALTER TABLE customers ALTER COLUMN full_name TYPE varchar(200);
```

```text
ERROR:  cannot alter type of a column used by a view or rule
DETAIL:  rule _RETURN on view order_summaries depends on column "full_name"
```

And `CREATE OR REPLACE VIEW` can only **add** columns at the end, not remove or retype existing ones:

```sql
CREATE OR REPLACE VIEW order_summaries AS SELECT o.id AS order_id, o.status FROM orders o;
```

```text
ERROR:  cannot drop columns from view
```

For migrations this means:

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Change                │ Procedure                                  │
╞═══════════════════════╪════════════════════════════════════════════╡
│ Add a column to a     │ CREATE OR REPLACE VIEW with the new column │
│ view                  │ at the end                                 │
├───────────────────────┼────────────────────────────────────────────┤
│ Remove / rename /     │ DROP VIEW and CREATE VIEW in the same      │
│ retype a view column  │ transaction (DDL is transactional, ch      │
│                       │ 09.7)                                      │
├───────────────────────┼────────────────────────────────────────────┤
│ Change a table column │ DROP VIEW, ALTER TABLE, CREATE VIEW, all   │
│ a view depends on     │ in one transaction                         │
├───────────────────────┼────────────────────────────────────────────┤
│ Many layered views    │ Script the drop/recreate order; tools like │
│                       │ migra or atlas help diff schemas           │
└───────────────────────┴────────────────────────────────────────────┘
```

`DROP ... CASCADE` silently drops every dependent view; avoid it in migrations unless you recreate them all.

---

## 11.6 Materialized views

🟡 **Important** — the standard way to make expensive reports fast.

A **materialized view** runs its query **once** and **stores the result** like a table. Reads are fast;
the data is a snapshot from the last refresh.

```sql
CREATE MATERIALIZED VIEW product_sales AS
SELECT p.id AS product_id, p.name,
       coalesce(sum(oi.quantity) FILTER (WHERE o.status IN ('paid', 'shipped')), 0)                AS units_sold,
       coalesce(sum(oi.quantity * oi.unit_price) FILTER (WHERE o.status IN ('paid', 'shipped')), 0) AS revenue
FROM products p
LEFT JOIN order_items oi ON oi.product_id = p.id
LEFT JOIN orders o       ON o.id = oi.order_id
GROUP BY p.id, p.name;

SELECT * FROM product_sales ORDER BY revenue DESC;
```

```text
 product_id |        name         | units_sold | revenue
------------+---------------------+------------+---------
          4 | Standing Desk       |          1 |  449.00
          3 | 27-inch Monitor     |          1 |  279.00
          1 | Mechanical Keyboard |          1 |   89.99
          2 | Wireless Mouse      |          3 |   73.50
(4 rows)
```

### Stale until refreshed

Order 5 (two monitors) gets paid:

```sql
UPDATE orders SET status = 'paid' WHERE id = 5;
SELECT product_id, name, units_sold, revenue FROM product_sales WHERE product_id = 3;
```

```text
 product_id |      name       | units_sold | revenue
------------+-----------------+------------+---------
          3 | 27-inch Monitor |          1 |  279.00
```

Unchanged: the materialized view does not know about the update.

```sql
REFRESH MATERIALIZED VIEW product_sales;
SELECT product_id, name, units_sold, revenue FROM product_sales WHERE product_id = 3;
```

```text
 product_id |      name       | units_sold | revenue
------------+-----------------+------------+---------
          3 | 27-inch Monitor |          3 |  837.00
```

### REFRESH ... CONCURRENTLY

A plain `REFRESH` locks the materialized view: **reads wait** until it finishes. `CONCURRENTLY` builds the
new result alongside and swaps in only the differences, so readers keep reading. It requires a **unique
index**:

```sql
REFRESH MATERIALIZED VIEW CONCURRENTLY product_sales;
```

```text
ERROR:  cannot refresh materialized view "public.product_sales" concurrently
HINT:  Create a unique index with no WHERE clause on one or more columns of the materialized view.
```

```sql
CREATE UNIQUE INDEX product_sales_product_id_key ON product_sales (product_id);
REFRESH MATERIALIZED VIEW CONCURRENTLY product_sales;      -- REFRESH MATERIALIZED VIEW
```

```text
┌─────────────┬────────────┬───────────────────────┬─────────────────┐
│             │ View       │ Materialized view     │ Table           │
│             │            │                       │ maintained by   │
│             │            │                       │ triggers        │
╞═════════════╪════════════╪═══════════════════════╪═════════════════╡
│ Stores data │ No         │ Yes (snapshot)        │ Yes (always     │
│             │            │                       │ current)        │
├─────────────┼────────────┼───────────────────────┼─────────────────┤
│ Read speed  │ Same as    │ Fast, indexable       │ Fast, indexable │
│             │ running    │                       │                 │
│             │ the query  │                       │                 │
├─────────────┼────────────┼───────────────────────┼─────────────────┤
│ Freshness   │ Always     │ As of the last        │ Current         │
│             │ current    │ REFRESH               │                 │
├─────────────┼────────────┼───────────────────────┼─────────────────┤
│ Write       │ None       │ None (cost is at      │ On every write  │
│ overhead    │            │ refresh time)         │ to the source   │
│             │            │                       │ tables          │
├─────────────┼────────────┼───────────────────────┼─────────────────┤
│ Complexity  │ Lowest     │ Low (schedule         │ Highest         │
│             │            │ refreshes)            │ (correct        │
│             │            │                       │ triggers for    │
│             │            │                       │ every change)   │
├─────────────┼────────────┼───────────────────────┼─────────────────┤
│ Use for     │ Reuse and  │ Dashboards, reports,  │ Values that     │
│             │ access     │ search pages that     │ must be exact   │
│             │ control    │ tolerate minutes of   │ in real time    │
│             │            │ delay                 │ (rare)          │
└─────────────┴────────────┴───────────────────────┴─────────────────┘
```

### Scheduling refreshes

PostgreSQL has no built-in automatic refresh. Common options:

- A cron job or a worker in your Node.js app running `REFRESH MATERIALIZED VIEW CONCURRENTLY ...`
  every few minutes (protect it with an advisory lock so only one instance runs it, chapter 9.18).
- The **pg_cron** extension (available on most managed PostgreSQL services):
  `SELECT cron.schedule('*/5 * * * *', 'REFRESH MATERIALIZED VIEW CONCURRENTLY product_sales');`

A refresh **re-runs the whole query**; for very large aggregates, incremental summary tables updated by
jobs or triggers can be cheaper. In `psql`, `\dm` lists materialized views; in the catalog they appear
with `relkind = 'm'` (views are `'v'`).

---

# Part 2 — Functions and procedures

## 11.7 Should logic live in the database?

🟢 **Essential** — a decision teams argue about; here is a pragmatic answer.

```text
┌───────────────────────────────────┬────────────────────────────────┐
│ In favour of logic in the         │ Against                        │
│ database                          │                                │
╞═══════════════════════════════════╪════════════════════════════════╡
│ One round trip instead of many    │ Harder to unit test, debug,    │
│ (place an order with 10 lines in  │ version and review than        │
│ one call)                         │ TypeScript                     │
├───────────────────────────────────┼────────────────────────────────┤
│ Rules enforced for every client:  │ Team skills: PL/pgSQL is       │
│ scripts, admin tools, other       │ another language to learn      │
│ services                          │                                │
├───────────────────────────────────┼────────────────────────────────┤
│ Data-heavy work happens next to   │ Scaling: database CPU is the   │
│ the data                          │ most expensive and hardest to  │
│                                   │ scale out                      │
├───────────────────────────────────┼────────────────────────────────┤
│ Atomic by default (a function     │ Business logic spread between  │
│ runs inside the caller's          │ two codebases                  │
│ transaction)                      │                                │
├───────────────────────────────────┼────────────────────────────────┤
│ Some guarantees are only possible │ Deployments must migrate       │
│ here (triggers, constraints)      │ functions in lock-step with    │
│                                   │ code                           │
└───────────────────────────────────┴────────────────────────────────┘
```

A balanced position used by many teams:

- **Always in the database:** constraints (chapter 5), and triggers for mechanical, data-centred rules:
  `updated_at`, audit trails, counters, invariants spanning rows.
- **Often in the database:** small SQL functions that encapsulate a query or calculation used everywhere
  (`order_total`, `slugify`), and set-based operations where round trips dominate.
- **Usually in the application:** workflows, external calls (payments, emails), permissions that depend on
  application concepts, anything that changes with product requirements weekly.

Whatever you put in the database lives in **migrations**, under code review, like application code
(chapter 14).

---

## 11.8 SQL functions

🟢 **Essential**

A function written in plain SQL: the body is one or more SQL statements, and the result of the last one is
returned.

### Returning a value

```sql
CREATE FUNCTION order_total(p_order_id bigint) RETURNS numeric
LANGUAGE sql STABLE
AS $$
    SELECT coalesce(sum(quantity * unit_price), 0)
    FROM order_items
    WHERE order_id = p_order_id;
$$;

SELECT id, status, order_total(id) AS total FROM orders ORDER BY id;
```

```text
 id |  status   | total
----+-----------+--------
  1 | shipped   | 138.99
  2 | paid      | 279.00
  3 | shipped   | 473.50
  4 | cancelled |  89.99
  5 | pending   | 558.00
(5 rows)
```

- `$$ ... $$` is **dollar quoting** (chapter 3.7): the body can contain single quotes without escaping.
- Prefix parameters (`p_order_id`) so they never collide with column names.
- `STABLE` tells the planner the function does not modify data and returns the same result within one
  statement (11.11).

### Returning a table

```sql
CREATE FUNCTION customer_orders(p_customer_id bigint)
RETURNS TABLE (order_id bigint, status text, placed_at timestamptz, total numeric)
LANGUAGE sql STABLE
AS $$
    SELECT o.id, o.status, o.placed_at, order_total(o.id)
    FROM orders o
    WHERE o.customer_id = p_customer_id
    ORDER BY o.placed_at DESC;
$$;

SELECT * FROM customer_orders(1);
```

```text
 order_id | status  |       placed_at        | total
----------+---------+------------------------+--------
        2 | paid    | 2026-11-12 18:30:00+00 | 279.00
        1 | shipped | 2026-10-05 10:00:00+00 | 138.99
(2 rows)
```

A **set-returning function** is used in `FROM`, and can be joined per row with `LATERAL` (chapter 6.16):

```sql
SELECT c.full_name, co.*
FROM customers c
CROSS JOIN LATERAL customer_orders(c.id) co
WHERE c.country = 'India'
ORDER BY c.id, co.placed_at;
```

```text
 full_name | order_id | status  |       placed_at        | total
-----------+----------+---------+------------------------+--------
 Asha Rao  |        1 | shipped | 2026-10-05 10:00:00+00 | 138.99
 Asha Rao  |        2 | paid    | 2026-11-12 18:30:00+00 | 279.00
 Dina Shah |        5 | pending | 2026-11-25 20:00:00+00 | 558.00
(3 rows)
```

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Return clause              │ Returns                               │
╞════════════════════════════╪═══════════════════════════════════════╡
│ RETURNS numeric (any type) │ One value                             │
├────────────────────────────┼───────────────────────────────────────┤
│ RETURNS TABLE (col type,   │ Rows with these columns               │
│ ...)                       │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ RETURNS SETOF products     │ Rows shaped like a table (or          │
│                            │ composite type)                       │
├────────────────────────────┼───────────────────────────────────────┤
│ RETURNS void               │ Nothing (side effects only)           │
├────────────────────────────┼───────────────────────────────────────┤
│ OUT parameters             │ Several named values in one row       │
├────────────────────────────┼───────────────────────────────────────┤
│ RETURNS trigger            │ A trigger function (Part 3)           │
└────────────────────────────┴───────────────────────────────────────┘
```

### Defaults and named arguments

```sql
CREATE FUNCTION price_with_tax(p_price numeric, p_rate numeric DEFAULT 0.18, p_round boolean DEFAULT true)
RETURNS numeric LANGUAGE sql IMMUTABLE
AS $$ SELECT CASE WHEN p_round THEN round(p_price * (1 + p_rate), 2) ELSE p_price * (1 + p_rate) END $$;

SELECT price_with_tax(100)                                    AS default_rate,
       price_with_tax(100, 0.05)                              AS five_pct,
       price_with_tax(100, p_round => false, p_rate => 0.075) AS named_args;
```

```text
 default_rate | five_pct | named_args
--------------+----------+------------
       118.00 |   105.00 |    107.500
(1 row)
```

### SQL functions can be inlined

Simple SQL functions are often **inlined** into the calling query, like a view, so the planner optimizes
the combined query. This makes them the cheapest kind of function; use SQL when you do not need variables,
loops or exception handling.

---

## 11.9 PL/pgSQL fundamentals

🟡 **Important**

**PL/pgSQL** is PostgreSQL's procedural language: SQL plus variables, conditions, loops and exceptions. It
is the language of triggers and of multi-step functions.

### Structure

```sql
CREATE FUNCTION name(p_param type, ...) RETURNS type
LANGUAGE plpgsql
AS $$
DECLARE
    v_variable  type;               -- declarations
    v_row       products%ROWTYPE;   -- a variable shaped like a table row
BEGIN
    -- statements
    RETURN value;
END;
$$;
```

### A real example: placing an order in one call

```sql
CREATE FUNCTION place_order(p_customer_id bigint, p_items jsonb)
RETURNS bigint
LANGUAGE plpgsql
AS $$
DECLARE
    v_order_id  bigint;
    v_item      jsonb;
    v_product   products%ROWTYPE;
    v_qty       integer;
BEGIN
    IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'items must be a non-empty array' USING ERRCODE = 'invalid_parameter_value';
    END IF;

    INSERT INTO orders (customer_id) VALUES (p_customer_id) RETURNING id INTO v_order_id;

    FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
        v_qty := (v_item->>'qty')::int;

        SELECT * INTO v_product FROM products WHERE sku = v_item->>'sku' FOR UPDATE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'unknown product %', v_item->>'sku' USING ERRCODE = 'no_data_found';
        END IF;
        IF v_product.stock < v_qty THEN
            RAISE EXCEPTION 'not enough stock for % (have %, need %)', v_product.sku, v_product.stock, v_qty
                USING ERRCODE = 'check_violation', HINT = 'Reduce the quantity';
        END IF;

        UPDATE products SET stock = stock - v_qty WHERE id = v_product.id;
        INSERT INTO order_items (order_id, product_id, quantity, unit_price)
        VALUES (v_order_id, v_product.id, v_qty, v_product.price);
    END LOOP;

    RAISE NOTICE 'order % created with % lines', v_order_id, jsonb_array_length(p_items);
    RETURN v_order_id;
END;
$$;
```

```sql
SELECT place_order(2, '[{"sku": "KB-001", "qty": 2}, {"sku": "MS-002", "qty": 1}]') AS new_order;
```

```text
NOTICE:  order 6 created with 2 lines
 new_order
-----------
         6
(1 row)
```

Stock went from 25 to 23 (keyboard) and 120 to 119 (mouse). Now an order that fails on its **second** line:

```sql
SELECT place_order(2, '[{"sku": "KB-001", "qty": 1}, {"sku": "DK-004", "qty": 10}]');
```

```text
ERROR:  not enough stock for DK-004 (have 3, need 10)
HINT:  Reduce the quantity
CONTEXT:  PL/pgSQL function place_order(bigint,jsonb) line 22 at RAISE
```

```sql
SELECT sku, stock FROM products WHERE sku = 'KB-001';    -- still 23
SELECT count(*) AS orders FROM orders;                    -- still 6
```

The keyboard stock decrement and the new `orders` row from the failed call were **rolled back**: a function
runs inside the caller's statement, and an error undoes everything it did (chapter 9.5). The function is
atomic without any `BEGIN`/`COMMIT` of its own. `FOR UPDATE` locks each product row so two concurrent orders
cannot both take the last unit (chapter 9.14).

### Syntax reference

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Construct            │ Example                                     │
╞══════════════════════╪═════════════════════════════════════════════╡
│ Assignment           │ v_qty := (v_item->>'qty')::int;             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Query into variables │ SELECT stock, price INTO v_stock, v_price   │
│                      │ FROM products WHERE id = p_id;              │
├──────────────────────┼─────────────────────────────────────────────┤
│ Was a row found?     │ IF NOT FOUND THEN ... END IF; (set by       │
│                      │ SELECT INTO, UPDATE, DELETE, INSERT)        │
├──────────────────────┼─────────────────────────────────────────────┤
│ Strict single row    │ SELECT ... INTO STRICT v ... (error if zero │
│                      │ or several rows)                            │
├──────────────────────┼─────────────────────────────────────────────┤
│ Statement result     │ INSERT ... RETURNING id INTO v_id;          │
│ into a variable      │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Run a query, discard │ PERFORM pg_notify('channel', 'payload');    │
│ the result           │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Conditions           │ IF ... THEN ... ELSIF ... THEN ... ELSE ... │
│                      │ END IF; / CASE ... END CASE;                │
├──────────────────────┼─────────────────────────────────────────────┤
│ Loop over a query    │ FOR v_row IN SELECT ... LOOP ... END LOOP;  │
├──────────────────────┼─────────────────────────────────────────────┤
│ Loop over a range    │ FOR i IN 1..10 LOOP ... END LOOP;           │
├──────────────────────┼─────────────────────────────────────────────┤
│ Loop with exit       │ LOOP ... EXIT WHEN condition; END LOOP; /   │
│                      │ WHILE condition LOOP ... END LOOP;          │
├──────────────────────┼─────────────────────────────────────────────┤
│ Rows affected        │ GET DIAGNOSTICS v_count = ROW_COUNT;        │
├──────────────────────┼─────────────────────────────────────────────┤
│ Return rows (RETURNS │ RETURN QUERY SELECT ...; / RETURN NEXT;     │
│ TABLE / SETOF)       │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Dynamic SQL          │ EXECUTE format('SELECT count(*) FROM %I',   │
│                      │ p_table) INTO v_count;                      │
├──────────────────────┼─────────────────────────────────────────────┤
│ Log a message        │ RAISE NOTICE 'value: %', v; (also DEBUG,    │
│                      │ LOG, INFO, WARNING)                         │
└──────────────────────┴─────────────────────────────────────────────┘
```

`GET DIAGNOSTICS` in practice:

```sql
CREATE FUNCTION deactivate_inactive_customers(p_since timestamptz) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v_count integer;
BEGIN
    UPDATE customers c SET is_active = false
    WHERE c.is_active
      AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id AND o.placed_at >= p_since);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;

SELECT deactivate_inactive_customers('2026-11-10') AS deactivated;    -- 1 (Chen)
```

> ⚠️ **Dynamic SQL and injection.** `EXECUTE` runs a string as SQL. Always build it with
> `format('%I', identifier)` and `format('%L', literal)` or pass values with `EXECUTE ... USING $1`. Never
> concatenate user input into the string.

> **Prefer set-based SQL inside PL/pgSQL.** A `FOR` loop that runs one `UPDATE` per row is far slower than a
> single `UPDATE ... FROM`. Loop only when each row really needs different logic (as `place_order` does to
> report which SKU failed).

---

## 11.10 Raising and handling errors

🟡 **Important**

### RAISE EXCEPTION

```sql
RAISE EXCEPTION 'not enough stock for % (have %, need %)', v_sku, v_stock, v_qty
    USING ERRCODE = 'check_violation', HINT = 'Reduce the quantity';
```

- `%` placeholders are filled in order.
- `ERRCODE` sets the SQLSTATE your application sees. Prefer meaningful standard condition names (table below);
  without it the code is `P0001` (`raise_exception`).
- `HINT`, `DETAIL` and `MESSAGE` fill the matching error fields.

What Node.js receives (tested with the `pg` driver):

```text
{"code":"23514","message":"not enough stock for DK-004 (have 3, need 10)","hint":"Reduce the quantity","where":"PL/pgSQL function place_order(bigint,jsonb) line 1 at RAISE"}
{"code":"P0002","message":"unknown product NOPE","where":"PL/pgSQL function place_order(bigint,jsonb) line 1 at RAISE"}
{"code":"22023","message":"items must be a non-empty array","where":"PL/pgSQL function place_order(bigint,jsonb) line 1 at RAISE"}
{"code":"P0001","message":"something failed","where":"PL/pgSQL function plain_raise() line 1 at RAISE"}
```

So the error-mapping helper from chapter 5.12 handles function errors too: `23514` → 422, `P0002` → 404,
`22023` → 400.

```text
┌───────────────────────────┬──────────┬─────────────────────────────┐
│ ERRCODE name              │ SQLSTATE │ Good for                    │
╞═══════════════════════════╪══════════╪═════════════════════════════╡
│ raise_exception (default) │ P0001    │ Generic application error   │
├───────────────────────────┼──────────┼─────────────────────────────┤
│ no_data_found             │ P0002    │ Referenced entity does not  │
│                           │          │ exist                       │
├───────────────────────────┼──────────┼─────────────────────────────┤
│ invalid_parameter_value   │ 22023    │ Bad input                   │
├───────────────────────────┼──────────┼─────────────────────────────┤
│ check_violation           │ 23514    │ Business rule violated      │
├───────────────────────────┼──────────┼─────────────────────────────┤
│ unique_violation          │ 23505    │ Duplicate                   │
├───────────────────────────┼──────────┼─────────────────────────────┤
│ insufficient_privilege    │ 42501    │ Not allowed                 │
├───────────────────────────┼──────────┼─────────────────────────────┤
│ serialization_failure     │ 40001    │ Ask the caller to retry     │
└───────────────────────────┴──────────┴─────────────────────────────┘
```

### Catching errors: EXCEPTION blocks

```sql
CREATE FUNCTION safe_divide(a numeric, b numeric) RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    RETURN a / b;
EXCEPTION
    WHEN division_by_zero THEN
        RAISE NOTICE 'division by zero, returning NULL';
        RETURN NULL;
END;
$$;

SELECT safe_divide(10, 4) AS ok, safe_divide(1, 0) AS by_zero;
```

```text
NOTICE:  division by zero, returning NULL
         ok         | by_zero
--------------------+---------
 2.5000000000000000 |  (null)
(1 row)
```

An `EXCEPTION` block works like a savepoint (chapter 9.6): changes made inside the block before the error are
undone, and execution continues after it. Inside the handler, `SQLSTATE` and `SQLERRM` hold the code and
message; `GET STACKED DIAGNOSTICS` gives more detail.

Rules:

- Catch **specific** conditions (`unique_violation`, `division_by_zero`), not `WHEN OTHERS`, which hides bugs.
- If you catch an error you cannot handle, re-raise it (`RAISE;`).
- Every `BEGIN ... EXCEPTION` block creates a subtransaction: noticeably slower inside loops over many rows.

---

## 11.11 Function options: volatility, STRICT, SECURITY DEFINER

🟡 **Important**

### Volatility

Every function declares how its result may change. The planner relies on it, and **lying about it causes
wrong results**.

```text
┌─────────────┬───────────────┬────────────────────┬─────────────────┐
│ Volatility  │ Promise       │ Examples           │ Consequences    │
╞═════════════╪═══════════════╪════════════════════╪═════════════════╡
│ IMMUTABLE   │ Same          │ lower(),           │ Can be used in  │
│             │ arguments,    │ slugify(),         │ indexes and     │
│             │ same result   │ price_with_tax()   │ generated       │
│             │ forever; no   │                    │ columns; may be │
│             │ database      │                    │ evaluated once  │
│             │ reads         │                    │ at planning     │
│             │               │                    │ time            │
├─────────────┼───────────────┼────────────────────┼─────────────────┤
│ STABLE      │ Same result   │ order_total(),     │ Can be used in  │
│             │ within one    │ now(),             │ index scans'    │
│             │ statement;    │ current_setting()  │ comparisons;    │
│             │ may read the  │                    │ cannot be       │
│             │ database      │                    │ indexed         │
├─────────────┼───────────────┼────────────────────┼─────────────────┤
│ VOLATILE    │ Anything: may │ random(),          │ Evaluated for   │
│ (default)   │ change at     │ nextval(),         │ every row,      │
│             │ every call or │ place_order()      │ never optimized │
│             │ modify data   │                    │ away            │
└─────────────┴───────────────┴────────────────────┴─────────────────┘
```

```sql
CREATE FUNCTION slugify(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT trim(both '-' from regexp_replace(lower(p), '[^a-z0-9]+', '-', 'g'))
$$;
SELECT slugify('  Mechanical Keyboard (US layout)!  ');      -- mechanical-keyboard-us-layout
CREATE INDEX products_slug_idx ON products (slugify(name));   -- allowed: IMMUTABLE
```

A function left at the default (`VOLATILE`) cannot be indexed:

```sql
CREATE FUNCTION bad_volatile_plpgsql(p text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN RETURN lower(p); END $$;
CREATE INDEX products_bad2_idx ON products (bad_volatile_plpgsql(name));
```

```text
ERROR:  functions in index expression must be marked IMMUTABLE
```

(Curiously, the same body written as a one-line **SQL** function without a volatility label was accepted in
our test, because PostgreSQL inlined it into the immutable `lower()` before checking. Do not rely on that:
always declare volatility explicitly.)

⚠️ Marking a function `IMMUTABLE` when it reads a table (or depends on the time zone or a setting) is a lie
the planner believes: indexes built on it become **silently wrong** when the data changes. Mark functions that
read tables `STABLE`.

`\df+ order_total` shows a function's volatility, parallel safety, security and language:

```text
 Schema |    Name     | Result data type | Argument data types | Type | Volatility | Parallel |  Owner   | Security | ...
--------+-------------+------------------+---------------------+------+------------+----------+----------+----------+----
 public | order_total | numeric          | p_order_id bigint   | func | stable     | unsafe   | postgres | invoker  | ...
```

### STRICT

`STRICT` (also written `RETURNS NULL ON NULL INPUT`) means "if any argument is NULL, return NULL without
running the body". It saves NULL checks, and is why `jsonb_set(..., NULL)` returns NULL (chapter 10.12).

### PARALLEL SAFE

Functions are `PARALLEL UNSAFE` by default, which prevents parallel query plans for queries that call them.
Mark pure functions (no writes, no session state) `PARALLEL SAFE` if they are used in large analytical
queries.

### SECURITY DEFINER

Normally a function runs with the **caller's** permissions (`SECURITY INVOKER`). `SECURITY DEFINER` runs it
with the **owner's** permissions, like `sudo` for one operation:

```sql
CREATE FUNCTION customer_count_by_country()
RETURNS TABLE (country text, customers bigint)
LANGUAGE sql STABLE
SECURITY DEFINER
SET search_path = public, pg_temp                 -- essential with SECURITY DEFINER
AS $$ SELECT country, count(*) FROM customers GROUP BY country ORDER BY country $$;

REVOKE ALL ON FUNCTION customer_count_by_country() FROM PUBLIC;    -- functions are executable by everyone by default
GRANT EXECUTE ON FUNCTION customer_count_by_country() TO support_agent;

SET ROLE support_agent;
SELECT * FROM customer_count_by_country();      -- works, although support_agent cannot read customers
```

```text
  country  | customers
-----------+-----------
 Canada    |         1
 India     |         2
 Singapore |         1
 UK        |         1
(4 rows)
```

⚠️ Two rules make `SECURITY DEFINER` safe:

1. **Always `SET search_path`** on the function. Otherwise a caller can create their own `customers` table
   (or function) in a schema earlier in their search path, and your privileged function would use it.
2. **`REVOKE ... FROM PUBLIC`**, then grant `EXECUTE` only to the roles that need it.

---

## 11.12 Procedures and transaction control

🟡 **Important**

A **procedure** (PostgreSQL 11+) is called with `CALL`, returns no value (or only `OUT`/`INOUT` parameters),
and, unlike a function, **can commit and roll back** inside its body. That makes procedures the tool for
long batch jobs that should not hold one giant transaction.

```sql
CREATE TABLE big_events AS
SELECT g AS id, timestamptz '2025-01-01' + g * interval '1 minute' AS created_at
FROM generate_series(1, 50000) g;

CREATE PROCEDURE purge_old_events(p_before timestamptz, p_batch int DEFAULT 10000)
LANGUAGE plpgsql AS $$
DECLARE v_deleted int;
BEGIN
    LOOP
        DELETE FROM big_events
        WHERE id IN (SELECT id FROM big_events WHERE created_at < p_before LIMIT p_batch);
        GET DIAGNOSTICS v_deleted = ROW_COUNT;
        RAISE NOTICE 'deleted % rows', v_deleted;
        EXIT WHEN v_deleted = 0;
        COMMIT;                        -- each batch is its own transaction
    END LOOP;
END;
$$;

CALL purge_old_events('2025-01-25');
```

```text
NOTICE:  deleted 10000 rows
NOTICE:  deleted 10000 rows
NOTICE:  deleted 10000 rows
NOTICE:  deleted 4559 rows
NOTICE:  deleted 0 rows
CALL
```

Each batch commits, so locks are released, other sessions are not blocked for long, vacuum can clean up behind
it, and a failure in batch 4 keeps batches 1-3. This is the pattern for purging old data, backfilling a new
column, or re-computing values on a large table (chapter 14 uses it for zero-downtime migrations).

Rules:

```text
BEGIN;
CALL purge_old_events('2025-01-30');
ERROR:  invalid transaction termination
CONTEXT:  PL/pgSQL function purge_old_events(timestamp with time zone,integer) line 9 at COMMIT

SELECT purge_old_events('2025-01-30');
ERROR:  purge_old_events(unknown) is a procedure
HINT:  To call a procedure, use CALL.
```

- A procedure can only `COMMIT` if it was `CALL`ed **outside** an explicit transaction block. Many drivers and
  ORMs wrap statements in transactions; call batch procedures from a plain connection.
- Use `CALL`, not `SELECT`.

```text
┌──────────────────┬──────────────────────────┬──────────────────────┐
│                  │ Function                 │ Procedure            │
╞══════════════════╪══════════════════════════╪══════════════════════╡
│ Invoked with     │ SELECT f(...) (anywhere  │ CALL p(...)          │
│                  │ an expression is         │                      │
│                  │ allowed)                 │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Returns          │ A value, a row or a set  │ Nothing (OUT / INOUT │
│                  │ of rows                  │ parameters only)     │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ COMMIT /         │ No                       │ Yes (when called     │
│ ROLLBACK inside  │                          │ outside a            │
│                  │                          │ transaction block)   │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Usable in        │ Yes                      │ No                   │
│ queries,         │                          │                      │
│ indexes,         │                          │                      │
│ triggers         │                          │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Typical use      │ Calculations, queries,   │ Batch jobs and       │
│                  │ atomic operations,       │ maintenance          │
│                  │ triggers                 │                      │
└──────────────────┴──────────────────────────┴──────────────────────┘
```

---

## 11.13 Managing and calling functions

🟢 **Essential**

### Changing and dropping

```sql
CREATE OR REPLACE FUNCTION order_total(p_order_id bigint) RETURNS numeric ...   -- replace the body
DROP FUNCTION IF EXISTS order_total(bigint);                                     -- the signature identifies it
```

- `CREATE OR REPLACE` can change the body and options, but **not** the return type or parameter names/types;
  for those, drop and recreate (in one transaction).
- Functions are identified by **name + argument types**: `f(bigint)` and `f(text)` are two different functions
  (**overloading**). Avoid overloading in application schemas: it makes `DROP` and error messages confusing,
  and an unexpected argument type may call the "wrong" one.
- Store every function in a **migration file**, reviewed and versioned like application code. Writing
  `CREATE OR REPLACE` in a migration that runs again later is safe.
- `\df` lists functions, `\sf name` shows a function's source.

### Calling from Node.js

```ts
// A function returning one value
const { rows } = await pool.query(
  'SELECT place_order($1, $2) AS order_id',
  [customerId, JSON.stringify(items)],                  // jsonb parameter: stringify (ch 10.18)
);
const orderId = rows[0].order_id;                       // '7' (a string: bigint, ch 03.22)

// A set-returning function
const orders = await pool.query('SELECT * FROM customer_orders($1)', [customerId]);

// A procedure
await pool.query('CALL purge_old_events($1)', [cutoff]);
```

Errors raised in the function arrive as normal `DatabaseError`s with the `ERRCODE` you chose (11.10). Calling
a function that does not exist (or with arguments of the wrong type) fails with `42883`
(`function ... does not exist`), a common symptom of a forgotten migration.

---

# Part 3 — Triggers

## 11.14 Trigger fundamentals

🟢 **Essential**

A **trigger** runs a function **automatically** when rows are inserted, updated, deleted or truncated. It runs
inside the same transaction as the statement that fired it, for every client, whatever code path wrote the
data.

```sql
CREATE TRIGGER name
    { BEFORE | AFTER | INSTEAD OF } { INSERT | UPDATE [ OF column, ... ] | DELETE | TRUNCATE } [ OR ... ]
    ON table
    [ REFERENCING { OLD | NEW } TABLE AS name ]           -- transition tables (11.19)
    FOR EACH { ROW | STATEMENT }
    [ WHEN ( condition ) ]
    EXECUTE FUNCTION trigger_function();
```

The function is written separately, `RETURNS trigger`, and can be shared by many triggers.

```mermaid
flowchart LR
    S["INSERT / UPDATE / DELETE"] --> B["BEFORE ROW triggers<br/>(can change NEW or skip the row)"]
    B --> C["Constraints checked,<br/>row written"]
    C --> A["AFTER ROW triggers<br/>(see the final row; audit, counters, notify)"]
    A --> ST["AFTER STATEMENT triggers<br/>(once per statement)"]
    ST --> E["Statement completes"]
```

### Choosing timing and level

```text
┌─────────────┬────────────────┬─────────────┬───────────────────────┐
│ Kind        │ Runs           │ Can modify  │ Typical uses          │
│             │                │ the row?    │                       │
╞═════════════╪════════════════╪═════════════╪═══════════════════════╡
│ BEFORE ROW  │ Before each    │ Yes: change │ updated_at,           │
│             │ row is written │ NEW, or     │ normalizing values,   │
│             │                │ RETURN NULL │ validation            │
│             │                │ to skip the │                       │
│             │                │ row         │                       │
├─────────────┼────────────────┼─────────────┼───────────────────────┤
│ AFTER ROW   │ After each row │ No (the row │ Audit logs, counters, │
│             │ is written     │ is final)   │ notifications,        │
│             │                │             │ cascading changes     │
├─────────────┼────────────────┼─────────────┼───────────────────────┤
│ BEFORE /    │ Once per       │ No          │ Statement-level       │
│ AFTER       │ statement,     │             │ logging; with         │
│ STATEMENT   │ even if 0 rows │             │ transition tables,    │
│             │ changed        │             │ efficient bulk        │
│             │                │             │ processing            │
├─────────────┼────────────────┼─────────────┼───────────────────────┤
│ INSTEAD OF  │ Instead of     │ It does the │ Updatable complex     │
│ ROW         │ writing (views │ write       │ views (11.3)          │
│             │ only)          │ itself      │                       │
└─────────────┴────────────────┴─────────────┴───────────────────────┘
```

### Special variables

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Variable               │ Meaning                                   │
╞════════════════════════╪═══════════════════════════════════════════╡
│ NEW                    │ The new row (INSERT, UPDATE); NULL for    │
│                        │ DELETE                                    │
├────────────────────────┼───────────────────────────────────────────┤
│ OLD                    │ The old row (UPDATE, DELETE); NULL for    │
│                        │ INSERT                                    │
├────────────────────────┼───────────────────────────────────────────┤
│ TG_OP                  │ 'INSERT', 'UPDATE', 'DELETE' or           │
│                        │ 'TRUNCATE'                                │
├────────────────────────┼───────────────────────────────────────────┤
│ TG_TABLE_NAME,         │ The table that fired the trigger          │
│ TG_TABLE_SCHEMA        │                                           │
├────────────────────────┼───────────────────────────────────────────┤
│ TG_WHEN, TG_LEVEL      │ 'BEFORE'/'AFTER'/'INSTEAD OF',            │
│                        │ 'ROW'/'STATEMENT'                         │
├────────────────────────┼───────────────────────────────────────────┤
│ TG_ARGV[]              │ Arguments given in CREATE TRIGGER ...     │
│                        │ EXECUTE FUNCTION f('arg')                 │
└────────────────────────┴───────────────────────────────────────────┘
```

### Return values

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Trigger                │ Return                                    │
╞════════════════════════╪═══════════════════════════════════════════╡
│ BEFORE ROW INSERT /    │ NEW (possibly modified) to proceed; NULL  │
│ UPDATE                 │ to silently skip this row                 │
├────────────────────────┼───────────────────────────────────────────┤
│ BEFORE ROW DELETE      │ OLD to proceed; NULL to skip              │
├────────────────────────┼───────────────────────────────────────────┤
│ AFTER ROW, any         │ Ignored: RETURN NULL by convention        │
│ STATEMENT trigger      │                                           │
├────────────────────────┼───────────────────────────────────────────┤
│ Raising an exception   │ Aborts the whole statement (and the       │
│                        │ transaction)                              │
└────────────────────────┴───────────────────────────────────────────┘
```

---

## 11.15 Pattern: updated_at

🟢 **Essential** — the most common trigger in every application.

`DEFAULT now()` only applies on `INSERT`. To keep `updated_at` correct on every update, from every code path:

```sql
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER products_set_updated_at  BEFORE UPDATE ON products  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER orders_set_updated_at    BEFORE UPDATE ON orders    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER customers_set_updated_at BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION set_updated_at();
```

One function, reused by every table.

```sql
UPDATE products SET price = 269.00 WHERE sku = 'MN-003' RETURNING sku, price, updated_at;
```

```text
  sku   | price  |          updated_at
--------+--------+-------------------------------
 MN-003 | 269.00 | 2026-11-29 14:56:07.361081+00
(1 row)
```

It also wins over application code that tries to set the column (it runs after the `SET`):

```sql
UPDATE products SET updated_at = '2000-01-01' WHERE sku = 'MN-003'
RETURNING updated_at > '2020-01-01' AS overwritten_by_trigger;      -- t
```

### Skip no-op updates

ORMs often send `UPDATE ... SET` with unchanged values. To leave `updated_at` alone when nothing changed, add a
`WHEN` condition:

```sql
CREATE OR REPLACE TRIGGER products_set_updated_at
    BEFORE UPDATE ON products
    FOR EACH ROW
    WHEN (OLD.* IS DISTINCT FROM NEW.*)
    EXECUTE FUNCTION set_updated_at();

UPDATE products SET price = price WHERE sku = 'KB-001' RETURNING updated_at = '2026-01-01 00:00:00+00' AS unchanged;  -- t
```

`IS DISTINCT FROM` compares whole rows NULL-safely (chapter 2.6). `CREATE OR REPLACE TRIGGER` needs PostgreSQL 14+.

🍃 Mongoose's `timestamps: true` option does the same in application code; the trigger also covers scripts,
migrations and other services.

---

## 11.16 Pattern: audit log

🟡 **Important**

Record every change to a table, with the before and after values:

```sql
CREATE FUNCTION audit_row_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO audit_log (table_name, row_id, action, new_data)
        VALUES (TG_TABLE_NAME, NEW.id::text, TG_OP, to_jsonb(NEW));
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO audit_log (table_name, row_id, action, old_data, new_data)
        VALUES (TG_TABLE_NAME, NEW.id::text, TG_OP, to_jsonb(OLD), to_jsonb(NEW));
        RETURN NEW;
    ELSE
        INSERT INTO audit_log (table_name, row_id, action, old_data)
        VALUES (TG_TABLE_NAME, OLD.id::text, TG_OP, to_jsonb(OLD));
        RETURN OLD;
    END IF;
END;
$$;

CREATE TRIGGER products_audit
    AFTER INSERT OR UPDATE OR DELETE ON products
    FOR EACH ROW EXECUTE FUNCTION audit_row_change();

INSERT INTO products (sku, name, price, stock) VALUES ('WC-005', 'HD Webcam', 59.00, 40);
UPDATE products SET price = 54.00, stock = 35 WHERE sku = 'WC-005';
DELETE FROM products WHERE sku = 'WC-005';

SELECT id, action, row_id, old_data->>'price' AS old_price, new_data->>'price' AS new_price, changed_by
FROM audit_log ORDER BY id;
```

```text
 id | action | row_id | old_price | new_price | changed_by
----+--------+--------+-----------+-----------+------------
  1 | INSERT | 5      | (null)    | 59.00     | postgres
  2 | UPDATE | 5      | 59.00     | 54.00     | postgres
  3 | DELETE | 5      | 54.00     | (null)    | postgres
(3 rows)
```

The deleted product is gone from `products`, but its full history remains. `to_jsonb(NEW)` captures the whole
row (chapter 10.11), so the same function works for any table with an `id` column.

### Showing only what changed

```sql
CREATE FUNCTION jsonb_diff(old_row jsonb, new_row jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value)), '{}')
    FROM jsonb_each(new_row) n
    LEFT JOIN jsonb_each(old_row) o ON o.key = n.key
    WHERE o.value IS DISTINCT FROM n.value;
$$;

SELECT action, jsonb_diff(old_data, new_data) AS changes FROM audit_log WHERE action = 'UPDATE';
```

```text
 UPDATE | {"price": {"to": 54.00, "from": 59.00}, "stock": {"to": 35, "from": 40}, "updated_at": {"to": "2026-11-29T14:56:07.368014+00:00", "from": "2026-11-29T14:56:07.366306+00:00"}}
```

Exercise task 6 stores only this diff (and skips no-op updates) to keep the audit table small.

### Who made the change?

`current_user` is the **database** role, which is the same for every request coming from your API. To record
the application user, set a transaction-local setting from Node.js and read it in the trigger:

```sql
-- in the application, inside the transaction
SELECT set_config('app.user_id', $1, true);            -- true = local to this transaction

-- in the trigger function
INSERT INTO audit_log (..., changed_by) VALUES (..., coalesce(current_setting('app.user_id', true), current_user));
```

The same technique feeds row-level security policies (chapter 15). Audit tables grow forever: index
`(table_name, row_id, changed_at)` and plan retention or partitioning by date.

---

## 11.17 Pattern: maintaining a counter (and cascading triggers)

🟡 **Important**

Chapter 4.9 showed a denormalized `comment_count` drifting when one code path forgot to update it. A trigger
cannot forget:

```sql
CREATE FUNCTION maintain_review_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE products SET review_count = review_count + 1 WHERE id = NEW.product_id;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE products SET review_count = review_count - 1 WHERE id = OLD.product_id;
    ELSIF NEW.product_id IS DISTINCT FROM OLD.product_id THEN       -- a review moved to another product
        UPDATE products SET review_count = review_count - 1 WHERE id = OLD.product_id;
        UPDATE products SET review_count = review_count + 1 WHERE id = NEW.product_id;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER reviews_maintain_count
    AFTER INSERT OR UPDATE OF product_id OR DELETE ON reviews
    FOR EACH ROW EXECUTE FUNCTION maintain_review_count();

INSERT INTO reviews (product_id, customer_id, rating) VALUES (1, 1, 5), (1, 2, 4), (2, 3, 3);
UPDATE reviews SET product_id = 2 WHERE customer_id = 2;
DELETE FROM reviews WHERE customer_id = 1;

SELECT p.sku, p.review_count, (SELECT count(*) FROM reviews r WHERE r.product_id = p.id) AS actual
FROM products p WHERE id IN (1, 2) ORDER BY id;
```

```text
  sku   | review_count | actual
--------+--------------+--------
 KB-001 |            0 |      0
 MS-002 |            2 |      2
(2 rows)
```

Cached and actual counts agree through inserts, a move and a delete. `UPDATE OF product_id` fires the trigger
only when that column is in the `SET` list (editing a review's text does not touch the counter).

### ⚠️ Cascading triggers

The counter trigger **updates `products`**, and `products` has its own triggers: `updated_at` and the audit
trigger. So inserting reviews silently wrote product audit rows:

```sql
SELECT count(*) AS audit_rows_from_counter FROM audit_log WHERE action = 'UPDATE';     -- 7
```

Six of those seven rows come from review changes, not from anyone editing a product. Triggers that write to
tables with triggers form **chains**; each link multiplies the work and surprises the next developer. Keep
chains short, document them, and consider excluding counter-only updates from the audit (for example
`WHEN (OLD.review_count IS NOT DISTINCT FROM NEW.review_count)` on the audit trigger).

### ⚠️ Hot rows

Every new review for a popular product updates **the same product row**, so concurrent reviews queue on that
row lock (chapter 9.15). For very hot counters (likes on a viral post), record events in a table and
aggregate periodically, or shard the counter.

---

## 11.18 Pattern: cross-row rules, and the race condition

🟡 **Important**

Some rules involve **other rows**, which `CHECK` constraints cannot see (chapter 5.7). "A team cannot have more
members than `max_members`":

```sql
CREATE FUNCTION enforce_team_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_max int; v_count int;
BEGIN
    SELECT max_members INTO v_max FROM teams WHERE id = NEW.team_id FOR UPDATE;   -- lock the team row
    SELECT count(*) INTO v_count FROM team_members WHERE team_id = NEW.team_id;
    IF v_count >= v_max THEN
        RAISE EXCEPTION 'team % is full (% of % members)', NEW.team_id, v_count, v_max
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER team_members_limit BEFORE INSERT ON team_members
    FOR EACH ROW EXECUTE FUNCTION enforce_team_limit();

INSERT INTO team_members VALUES (1, 2);      -- team 1 (max 2) now has 2 members
INSERT INTO team_members VALUES (1, 3);
```

```text
ERROR:  team 1 is full (2 of 2 members)
CONTEXT:  PL/pgSQL function enforce_team_limit() line 7 at RAISE
```

### Why the FOR UPDATE matters

The same trigger **without** `FOR UPDATE` was tested with four concurrent inserts into an empty team with
`max_members = 2` (a short `pg_sleep` widened the race window, as a busy server would):

```text
without FOR UPDATE: 4 inserts succeeded, team now has 4 members (max 2)
with FOR UPDATE   : 2 inserts succeeded, team now has 2 members (max 2)
```

Without the lock, all four transactions counted the members **before any of the others committed**, saw 0 or 1,
and all passed the check (a write skew, chapter 9.13). Locking the **parent** row (`teams`) serializes inserts
for the same team, so each one counts after the previous commits.

**A trigger is not automatically race-free.** Any trigger that reads other rows to decide must either lock a row
that all competitors lock, or run at `SERIALIZABLE` with retries.

### Preventing cycles in a tree

A foreign key cannot stop "A is the parent of B, and B is the parent of A" (chapter 5.8). A trigger with a
recursive CTE can:

```sql
CREATE FUNCTION prevent_category_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
    IF EXISTS (
        WITH RECURSIVE ancestors AS (
            SELECT id, parent_id FROM categories WHERE id = NEW.parent_id
            UNION ALL
            SELECT c.id, c.parent_id FROM categories c JOIN ancestors a ON c.id = a.parent_id
        )
        SELECT 1 FROM ancestors WHERE id = NEW.id
    ) THEN
        RAISE EXCEPTION 'category % cannot be moved under % (cycle)', NEW.id, NEW.parent_id;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER categories_no_cycle BEFORE INSERT OR UPDATE OF parent_id ON categories
    FOR EACH ROW EXECUTE FUNCTION prevent_category_cycle();

-- Electronics (1) > Computers (2) > Laptops (3)
UPDATE categories SET parent_id = 3 WHERE id = 1;     -- Electronics under Laptops?
UPDATE categories SET parent_id = 1 WHERE id = 1;     -- its own parent?
```

```text
ERROR:  category 1 cannot be moved under 3 (cycle)
ERROR:  category 1 cannot be moved under 1 (cycle)
```

```sql
INSERT INTO categories (name, parent_id) VALUES ('Gaming Laptops', 3) RETURNING id, parent_id;   -- OK
```

(Two concurrent moves could still create a cycle together; for admin-managed trees that is usually an accepted
risk, or serialize moves with an advisory lock, chapter 9.18.)

---

## 11.19 Statement-level triggers and transition tables

🔵 **Optional** · 🟡 **Important** for bulk-loaded tables

A `FOR EACH ROW` trigger runs once **per row**: a 200,000-row `INSERT` makes 200,000 function calls. A
`FOR EACH STATEMENT` trigger runs **once**, and with **transition tables** (PostgreSQL 10+) it can see all
affected rows as tables named `old_*` / `new_*`, so it can process them in one set-based statement.

```sql
CREATE TABLE price_change_log (changed_at timestamptz DEFAULT now(), products_changed int, avg_change_pct numeric);

CREATE FUNCTION log_price_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO price_change_log (products_changed, avg_change_pct)
    SELECT count(*), round(avg((n.price - o.price) / o.price * 100), 1)
    FROM new_prices n
    JOIN old_prices o ON o.id = n.id
    WHERE n.price IS DISTINCT FROM o.price;
    RETURN NULL;
END $$;

CREATE TRIGGER products_log_prices AFTER UPDATE ON products
    REFERENCING OLD TABLE AS old_prices NEW TABLE AS new_prices
    FOR EACH STATEMENT EXECUTE FUNCTION log_price_changes();

UPDATE products SET price = round(price * 1.10, 2);     -- a 10% price increase

SELECT products_changed, avg_change_pct FROM price_change_log;
```

```text
 products_changed | avg_change_pct
------------------+----------------
                4 |           10.0
(1 row)
```

One summary row for the whole statement. The same technique can write audit rows in bulk
(`INSERT INTO audit_log SELECT ... FROM new_rows`), which section 11.22 shows is about twice as fast as a row
trigger for large inserts.

---

## 11.20 LISTEN / NOTIFY: pushing events to Node.js

🟡 **Important**

PostgreSQL has a built-in publish/subscribe channel. A trigger calls `pg_notify(channel, payload)`; any
connection that ran `LISTEN channel` receives the message, **after the transaction commits**.

```sql
CREATE FUNCTION notify_order_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('order_events',
                      json_build_object('op', TG_OP, 'id', NEW.id, 'status', NEW.status)::text);
    RETURN NULL;
END; $$;

CREATE TRIGGER orders_notify AFTER INSERT OR UPDATE OF status ON orders
    FOR EACH ROW EXECUTE FUNCTION notify_order_change();
```

A Node.js listener (one dedicated connection):

```ts
const listener = await pool.connect();              // keep this client; do not release it
await listener.query('LISTEN order_events');
listener.on('notification', (msg) => {
  const event = JSON.parse(msg.payload!);
  console.log('notification on', msg.channel, event);
  // e.g. push to browsers over WebSocket / Server-Sent Events, invalidate a cache
});
```

What happened in the test:

```text
notification on order_events: {"op" : "UPDATE", "id" : 2, "status" : "shipped"}
(update inside an open transaction: no notification yet)
(committed)
notification on order_events: {"op" : "UPDATE", "id" : 5, "status" : "paid"}
(rolled back an update: no notification expected)
```

- Notifications are delivered **only on commit**, so listeners never hear about changes that were rolled back.
- In psql, `LISTEN low_stock;` shows notifications after your next command:
  `Asynchronous notification "low_stock" with payload "..." received from server process with PID 136.`

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Limitation                │ Consequence                            │
╞═══════════════════════════╪════════════════════════════════════════╡
│ Not durable: messages are │ Use it for cache invalidation and live │
│ lost if no listener is    │ UI updates, not for work that must     │
│ connected                 │ happen (use a jobs table / outbox, ch  │
│                           │ 09.22)                                 │
├───────────────────────────┼────────────────────────────────────────┤
│ Payload limit of about    │ Send IDs, not whole rows               │
│ 8,000 bytes               │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ Needs a dedicated,        │ Does not work through PgBouncer in     │
│ long-lived connection     │ transaction mode (ch 12)               │
├───────────────────────────┼────────────────────────────────────────┤
│ Identical notifications   │ Do not count notifications             │
│ in one transaction are    │                                        │
│ merged                    │                                        │
└───────────────────────────┴────────────────────────────────────────┘
```

---

## 11.21 Managing triggers

🟡 **Important**

### Listing

```sql
SELECT event_object_table AS table_name, trigger_name, action_timing AS timing,
       string_agg(event_manipulation, ', ') AS events
FROM information_schema.triggers
WHERE trigger_schema = 'public'
GROUP BY 1, 2, 3 ORDER BY 1, 2;
```

```text
  table_name  |      trigger_name       | timing |         events
--------------+-------------------------+--------+------------------------
 categories   | categories_no_cycle     | BEFORE | INSERT, UPDATE
 orders       | orders_notify           | AFTER  | INSERT, UPDATE
 orders       | orders_set_updated_at   | BEFORE | UPDATE
 products     | products_audit          | AFTER  | INSERT, DELETE, UPDATE
 products     | products_log_prices     | AFTER  | UPDATE
 products     | products_set_updated_at | BEFORE | UPDATE
 reviews      | reviews_maintain_count  | AFTER  | UPDATE, INSERT, DELETE
 team_members | team_members_limit      | BEFORE | INSERT
(8 rows)
```

`\d products` also lists a table's triggers; `pg_get_triggerdef(oid)` from `pg_trigger` returns the full
`CREATE TRIGGER` statement.

### Order of execution

Triggers of the same kind on the same table fire in **alphabetical order of their names**. If order matters
(normalize before validate), name them accordingly (`10_normalize`, `20_validate`) or merge them into one
function.

### Conditions: WHEN and UPDATE OF

```sql
-- Only when the status actually changes
CREATE TRIGGER ... BEFORE UPDATE OF status ON orders
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION ...;
```

A `WHEN` condition is evaluated **before** calling the function, which is much cheaper than returning early from
inside it. `UPDATE OF col` fires only when `col` appears in the `SET` list (even if its value does not change).

### Disabling triggers

```sql
ALTER TABLE products DISABLE TRIGGER products_audit;    -- for everyone, until re-enabled
ALTER TABLE products ENABLE TRIGGER products_audit;

SET session_replication_role = replica;                 -- this session only: skip ordinary triggers
-- bulk load ...
RESET session_replication_role;
```

Both were verified: updates in between did not add audit rows. `session_replication_role = replica` (superuser
only) also skips the internal triggers that **enforce foreign keys**, so it is a sharp tool for trusted bulk
loads and restores, never for application traffic. Disabling a trigger with `ALTER TABLE` takes a strong lock
on the table.

### Recursion

A trigger that updates its own table fires itself again:

```sql
CREATE FUNCTION rec_fn() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN UPDATE rec SET n = n + 1 WHERE id = NEW.id; RETURN NULL; END $$;
CREATE TRIGGER rec_t AFTER UPDATE ON rec FOR EACH ROW EXECUTE FUNCTION rec_fn();
UPDATE rec SET n = 1 WHERE id = 1;
```

```text
ERROR:  stack depth limit exceeded
HINT:  Increase the configuration parameter "max_stack_depth" (currently 512kB), after ensuring the platform's stack depth limit is adequate.
CONTEXT:  SQL statement "UPDATE rec SET n = n + 1 WHERE id = NEW.id"
PL/pgSQL function rec_fn() line 1 at SQL statement
SQL statement "UPDATE rec SET n = n + 1 WHERE id = NEW.id"
PL/pgSQL function rec_fn() line 1 at SQL statement
... (hundreds more lines)
```

Guard with `pg_trigger_depth()` (the nesting level of the current trigger), or better, use a `BEFORE` trigger
that modifies `NEW` instead of issuing a second `UPDATE`:

```sql
-- IF pg_trigger_depth() < 3 THEN UPDATE ... END IF;   -- stops the chain at depth 3
```

### Errors in triggers abort the statement

An exception in any trigger aborts the statement that fired it, and with it the whole transaction (chapter 9.5).
That is exactly what validation triggers rely on.

---

## 11.22 What triggers cost

🟡 **Important**

Inserting 200,000 rows in one statement, measured with `\timing`:

```text
┌───────────────┬────────────────────────────────┬────────┬──────────┐
│ Table         │ Trigger                        │ Time   │ Relative │
╞═══════════════╪════════════════════════════════╪════════╪══════════╡
│ bench_plain   │ none                           │ 353 ms │ 1x       │
├───────────────┼────────────────────────────────┼────────┼──────────┤
│ bench_row_trg │ BEFORE ROW: NEW.updated_at :=  │ 674 ms │ 1.9x     │
│               │ now()                          │        │          │
├───────────────┼────────────────────────────────┼────────┼──────────┤
│ bench_audit   │ AFTER ROW: INSERT INTO audit   │ 2,308  │ 6.5x     │
│               │ table per row                  │ ms     │          │
├───────────────┼────────────────────────────────┼────────┼──────────┤
│ bench_stmt    │ AFTER STATEMENT with a         │ 1,265  │ 3.6x     │
│               │ transition table: one INSERT   │ ms     │          │
│               │ ... SELECT                     │        │          │
└───────────────┴────────────────────────────────┴────────┴──────────┘
```

Observations:

- Even a trivial PL/pgSQL row trigger roughly doubles the cost of a bulk insert (function call overhead per row).
- A trigger that writes another row per row multiplies the write volume (and WAL, and vacuum work).
- Statement-level triggers with transition tables process the same data in one set-based operation, about
  **twice as fast** as the row trigger here.
- For normal OLTP traffic (a few rows per request), these overheads are microseconds per row and usually
  irrelevant. They matter for **imports, backfills and batch jobs**: consider statement-level triggers there,
  or disable triggers for trusted loads (11.21).

---

## 11.23 Where should each rule live?

🟢 **Essential**

```text
┌────────────────────┬─────────────────────────┬─────────────────────┐
│ Rule or behaviour  │ Best place              │ Why                 │
╞════════════════════╪═════════════════════════╪═════════════════════╡
│ Required value,    │ NOT NULL, CHECK (ch 05) │ Declarative, fast,  │
│ type, range,       │                         │ impossible to       │
│ format             │                         │ bypass              │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Uniqueness,        │ UNIQUE, FOREIGN KEY,    │ Race-free by        │
│ references, no     │ EXCLUDE (ch 05)         │ construction        │
│ overlap            │                         │                     │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ updated_at         │ BEFORE UPDATE trigger   │ Mechanical; every   │
│                    │                         │ code path           │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Audit history      │ AFTER trigger (or       │ Cannot be forgotten │
│                    │ logical decoding / CDC  │                     │
│                    │ at scale)               │                     │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Denormalized       │ AFTER trigger or        │ Trigger if it must  │
│ counters and       │ periodic job /          │ be exact now; job   │
│ totals             │ materialized view       │ if eventual is fine │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Cross-row limits   │ Trigger with a          │ Must be race-safe   │
│ (max members,      │ parent-row lock, or app │ either way          │
│ quota)             │ logic with the same     │                     │
│                    │ lock, or SERIALIZABLE   │                     │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ State machine      │ BEFORE UPDATE trigger   │ Trigger if many     │
│ (allowed status    │ (exercise) or app logic │ writers; app if one │
│ changes)           │                         │ service owns it     │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Multi-step         │ Application             │ Readability vs      │
│ business operation │ transaction, or a       │ round trips         │
│ (place order)      │ PL/pgSQL function to    │                     │
│                    │ cut round trips         │                     │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Reusable query or  │ View, or SQL function   │ One definition for  │
│ definition         │                         │ every consumer      │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Expensive report   │ Materialized view +     │ Fast reads,         │
│                    │ scheduled refresh       │ controlled          │
│                    │                         │ staleness           │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Calling external   │ Application (outbox for │ Never from a        │
│ services, sending  │ reliability, ch 09.22)  │ trigger: blocking,  │
│ email              │                         │ not transactional   │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Real-time UI       │ Trigger + NOTIFY, or    │ NOTIFY for simple   │
│ updates            │ logical replication /   │ cases               │
│                    │ CDC                     │                     │
└────────────────────┴─────────────────────────┴─────────────────────┘
```

---

## Common mistakes

```text
┌─────────────────────┬────────────────────┬─────────────────────────┐
│ Mistake             │ Consequence        │ Fix                     │
╞═════════════════════╪════════════════════╪═════════════════════════╡
│ Writable view       │ Inserted rows      │ WITH CHECK OPTION       │
│ without WITH CHECK  │ invisible through  │                         │
│ OPTION              │ the view; filters  │                         │
│                     │ bypassed           │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Relying on a view   │ Data exposed (or   │ Choose owner vs         │
│ for security        │ unexpectedly       │ security_invoker        │
│ without             │ blocked)           │ deliberately; prefer    │
│ understanding owner │                    │ RLS for tenancy         │
│ rights              │                    │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ DROP ... CASCADE in │ Dependent views    │ Drop and recreate views │
│ migrations          │ silently dropped   │ explicitly in one       │
│                     │                    │ transaction             │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Forgetting to       │ Stale dashboards   │ Scheduled REFRESH ...   │
│ refresh a           │                    │ CONCURRENTLY (unique    │
│ materialized view   │                    │ index required)         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Marking a           │ Wrong results,     │ STABLE for anything     │
│ table-reading       │ corrupt expression │ that reads tables or    │
│ function IMMUTABLE  │ indexes            │ settings                │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Leaving functions   │ No indexing, worse │ Declare IMMUTABLE /     │
│ VOLATILE by default │ plans              │ STABLE correctly        │
│ when they are pure  │                    │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ SECURITY DEFINER    │ Privilege          │ SET search_path = ...;  │
│ without SET         │ escalation         │ REVOKE FROM PUBLIC      │
│ search_path         │                    │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Concatenating input │ SQL injection      │ format('%I', ...),      │
│ into EXECUTE        │                    │ EXECUTE ... USING       │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Row-by-row loops in │ Slow               │ Set-based UPDATE ...    │
│ PL/pgSQL            │                    │ FROM / INSERT ...       │
│                     │                    │ SELECT                  │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ WHEN OTHERS         │ Bugs hidden        │ Catch specific          │
│ exception handlers  │                    │ conditions; re-raise    │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ CALLing a           │ invalid            │ Call from a plain       │
│ committing          │ transaction        │ connection              │
│ procedure inside a  │ termination        │                         │
│ transaction         │                    │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Cross-row check in  │ Limits exceeded    │ Lock a parent row FOR   │
│ a trigger without   │ under concurrency  │ UPDATE, or SERIALIZABLE │
│ locking             │ (4 members of 2)   │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Trigger chains      │ Hidden work,       │ Keep chains short; WHEN │
│ (counter -> audit   │ surprising audit   │ conditions; document    │
│ -> ...)             │ rows               │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Self-updating AFTER │ Infinite           │ BEFORE trigger          │
│ triggers            │ recursion, stack   │ modifying NEW;          │
│                     │ depth exceeded     │ pg_trigger_depth()      │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Business workflows  │ Nobody can find    │ Triggers for            │
│ hidden in triggers  │ the logic          │ mechanical,             │
│                     │                    │ data-centred rules only │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Sending email /     │ Slow, not rolled   │ Outbox table + worker,  │
│ calling APIs from   │ back with the      │ or NOTIFY for hints     │
│ triggers            │ transaction        │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Relying on NOTIFY   │ Lost events while  │ Jobs / outbox tables;   │
│ for guaranteed      │ listeners are down │ NOTIFY only as a        │
│ delivery            │                    │ wake-up signal          │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Functions and       │ Environments drift │ Migrations, reviewed    │
│ triggers created by │                    │ like code               │
│ hand in production  │                    │                         │
└─────────────────────┴────────────────────┴─────────────────────────┘
```

---

## Best practices

1. **Views** for reusable queries and stable interfaces; `WITH CHECK OPTION` on writable ones.
2. **Materialized views** for heavy reports, with a unique index and scheduled `REFRESH ... CONCURRENTLY`.
3. **SQL functions** first; PL/pgSQL only when you need variables, loops or exception handling.
4. **Prefix parameters** (`p_`) and variables (`v_`) to avoid name collisions with columns.
5. **Declare volatility honestly**: `IMMUTABLE` only for pure functions, `STABLE` for table reads.
6. **Raise errors with meaningful `ERRCODE`s** and map them in the API like constraint errors.
7. **`SECURITY DEFINER` only with `SET search_path`** and explicit `GRANT EXECUTE`.
8. **Procedures with `COMMIT`** for batch jobs on large tables.
9. **Triggers for mechanical rules** (`updated_at`, audit, counters, invariants), not for workflows.
10. **Make cross-row triggers race-safe** with a lock on a shared parent row.
11. **Use `WHEN` and `UPDATE OF`** to fire triggers only when needed; keep trigger chains short.
12. **Statement-level triggers with transition tables** for tables that receive bulk writes.
13. **NOTIFY for live updates**, never as the only record of something that must happen.
14. **Everything in migrations**: views, functions, triggers are code.

---

## Key takeaways

- A view is a stored query, expanded into the calling query (no extra cost); simple single-table views are
  updatable, and `WITH CHECK OPTION` keeps writes inside the view's filter.
- Views run with their owner's permissions by default; `security_invoker` (15+) uses the caller's.
- Views protect the columns they use; changing them requires dropping and recreating the view.
- Materialized views store results; they are stale until `REFRESH`, and `CONCURRENTLY` needs a unique index.
- SQL functions are simple and can be inlined; PL/pgSQL adds variables, `IF`, loops, `RAISE` and `EXCEPTION`.
- Functions run inside the caller's transaction: an error undoes everything they did.
- `RAISE EXCEPTION ... USING ERRCODE` controls the SQLSTATE your Node.js code sees.
- Volatility (`IMMUTABLE`/`STABLE`/`VOLATILE`) is a promise the planner trusts; only immutable functions can be
  indexed.
- `SECURITY DEFINER` runs with the owner's rights: always set `search_path` and restrict `EXECUTE`.
- Procedures (`CALL`) can `COMMIT` in batches when called outside a transaction block.
- Triggers run automatically, in the same transaction, for every client: `BEFORE` to modify or validate `NEW`,
  `AFTER` for audit, counters and notifications, `STATEMENT` with transition tables for bulk efficiency.
- Triggers that read other rows are not race-free: lock a parent row (4 members instead of 2 without it).
- Triggers can cascade through other tables' triggers, and recurse; keep them short and guarded.
- Row triggers cost little per row but multiply on bulk writes (6.5x for an audit trigger on 200,000 rows).
- `pg_notify` delivers messages to listeners on commit; useful for live updates, not durable.

---

## Practical exercise

Reload [sql/11-functions.sql](sql/11-functions.sql) to start from plain tables.

1. **A secure reporting view.** Create `customer_lifetime_value` (customer id, name, country, number of
   non-cancelled orders, revenue) and give the `support_agent` role access to the view **but not** to the
   underlying tables. Prove both.
2. **A fast daily report.** Create a materialized view `daily_sales` (day, orders, revenue, non-cancelled only)
   that can be refreshed without blocking readers. Insert a new paid order for an existing day and show the view
   before and after refreshing.
3. **A search function.** Write `search_products(p_query text, p_limit int DEFAULT 10)` returning
   `(id, sku, name, price)` for names containing the query, case-insensitively. A user typing `%` must not match
   every product.
4. **Cancel an order.** Write a PL/pgSQL function `cancel_order(p_order_id bigint) RETURNS integer` that
   restores stock for every line, sets the status to `cancelled` and returns the number of units restored. It
   must: return 0 if the order is already cancelled (idempotent), raise an error if it is shipped, raise "not
   found" for unknown orders, and be safe against concurrent cancellations.
5. **A status state machine.** Allow only these transitions: `pending → paid`, `pending → cancelled`,
   `paid → shipped`, `paid → cancelled`. Enforce it with a trigger, and make sure updates that do not change the
   status are not blocked.
6. **A compact audit trail.** Audit updates on `customers`, storing **only the changed columns** (excluding
   `updated_at`), and nothing at all for no-op updates.
7. **Low-stock alerts.** Send a `NOTIFY` on channel `low_stock` when a product's stock drops **below 5**, only at
   the moment it crosses the threshold (not on every further decrement). Test with `LISTEN` in psql.

<details>
<summary><strong>Show solutions</strong></summary>

**1.**

```sql
CREATE VIEW customer_lifetime_value AS
SELECT c.id AS customer_id, c.full_name, c.country,
       count(DISTINCT o.id) FILTER (WHERE o.status <> 'cancelled')                      AS orders,
       coalesce(sum(oi.quantity * oi.unit_price) FILTER (WHERE o.status <> 'cancelled'), 0) AS revenue
FROM customers c
LEFT JOIN orders o       ON o.customer_id = c.id
LEFT JOIN order_items oi ON oi.order_id = o.id
GROUP BY c.id;

CREATE ROLE support_agent LOGIN PASSWORD 'x';     -- skip if it already exists (roles are cluster-wide)
GRANT SELECT ON customer_lifetime_value TO support_agent;

SET ROLE support_agent;
SELECT * FROM customer_lifetime_value ORDER BY revenue DESC;
```

```text
 customer_id | full_name  |  country  | orders | revenue
-------------+------------+-----------+--------+---------
           4 | Dina Shah  | India     |      1 |  558.00
           2 | Ben Carter | USA       |      1 |  473.50
           1 | Asha Rao   | India     |      2 |  417.99
           3 | Chen Li    | Singapore |      0 |       0
(4 rows)
```

```sql
SELECT * FROM orders LIMIT 1;
-- ERROR:  permission denied for table orders
RESET ROLE;
```

`GROUP BY c.id` is enough to select the other customer columns (primary key, chapter 6.6). Both aggregates use
`FILTER` so that a customer with only cancelled orders still appears, with 0.

**2.**

```sql
CREATE MATERIALIZED VIEW daily_sales AS
SELECT o.placed_at::date AS day, count(DISTINCT o.id) AS orders, sum(oi.quantity * oi.unit_price) AS revenue
FROM orders o JOIN order_items oi ON oi.order_id = o.id
WHERE o.status <> 'cancelled'
GROUP BY 1;

CREATE UNIQUE INDEX daily_sales_day_key ON daily_sales (day);     -- required for CONCURRENTLY

INSERT INTO orders (customer_id, status, placed_at) VALUES (3, 'paid', '2026-11-25 08:00+00');
INSERT INTO order_items VALUES (currval(pg_get_serial_sequence('orders', 'id')), 2, 4, 24.50);

SELECT * FROM daily_sales WHERE day = '2026-11-25';
```

```text
    day     | orders | revenue
------------+--------+---------
 2026-11-25 |      1 |  558.00
```

```sql
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_sales;
SELECT * FROM daily_sales WHERE day = '2026-11-25';
```

```text
    day     | orders | revenue
------------+--------+---------
 2026-11-25 |      2 |  656.00
```

(`placed_at::date` uses the session time zone, chapter 3.10.)

**3.** Escape the `LIKE` wildcards in user input:

```sql
CREATE FUNCTION search_products(p_query text, p_limit int DEFAULT 10)
RETURNS TABLE (id bigint, sku text, name text, price numeric)
LANGUAGE sql STABLE
AS $$
    SELECT p.id, p.sku, p.name, p.price
    FROM products p
    WHERE p.name ILIKE '%' || replace(replace(replace(p_query, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    ORDER BY p.name
    LIMIT p_limit;
$$;

SELECT * FROM search_products('mo');
```

```text
 id |  sku   |      name       | price
----+--------+-----------------+--------
  3 | MN-003 | 27-inch Monitor | 279.00
  2 | MS-002 | Wireless Mouse  |  24.50
(2 rows)
```

```sql
SELECT * FROM search_products('%');                 -- (0 rows): % is treated literally
SELECT * FROM search_products('o', p_limit => 2);   -- named argument
```

```text
 id |  sku   |        name         | price
----+--------+---------------------+--------
  3 | MN-003 | 27-inch Monitor     | 279.00
  1 | KB-001 | Mechanical Keyboard |  89.99
(2 rows)
```

Backslash is escaped first, then `%` and `_`. On a large table, add a trigram index (chapter 8.15).

**4.**

```sql
CREATE FUNCTION cancel_order(p_order_id bigint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
    v_status   text;
    v_restored integer;
BEGIN
    SELECT status INTO v_status FROM orders WHERE id = p_order_id FOR UPDATE;   -- serialize cancellations
    IF NOT FOUND THEN
        RAISE EXCEPTION 'order % not found', p_order_id USING ERRCODE = 'no_data_found';
    ELSIF v_status = 'cancelled' THEN
        RETURN 0;                                                                  -- idempotent
    ELSIF v_status = 'shipped' THEN
        RAISE EXCEPTION 'order % is already shipped and cannot be cancelled', p_order_id
            USING ERRCODE = 'check_violation';
    END IF;

    UPDATE products p SET stock = p.stock + oi.quantity                           -- set-based, not a loop
    FROM order_items oi
    WHERE oi.order_id = p_order_id AND p.id = oi.product_id;

    SELECT coalesce(sum(quantity), 0) INTO v_restored FROM order_items WHERE order_id = p_order_id;
    UPDATE orders SET status = 'cancelled' WHERE id = p_order_id;
    RETURN v_restored;
END;
$$;
```

```sql
SELECT stock FROM products WHERE id = 3;           -- 8
SELECT cancel_order(5) AS restored_units;          -- 2 (order 5 had two monitors)
SELECT stock FROM products WHERE id = 3;           -- 10
SELECT cancel_order(5) AS second_call;             -- 0
SELECT cancel_order(1);
SELECT cancel_order(999);
```

```text
ERROR:  order 1 is already shipped and cannot be cancelled
CONTEXT:  PL/pgSQL function cancel_order(bigint) line 12 at RAISE
ERROR:  order 999 not found
CONTEXT:  PL/pgSQL function cancel_order(bigint) line 8 at RAISE
```

`FOR UPDATE` makes a concurrent second call wait, then see `cancelled` and return 0, so stock is never restored
twice.

**5.**

```sql
CREATE FUNCTION enforce_order_status_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT (
        (OLD.status = 'pending' AND NEW.status IN ('paid', 'cancelled')) OR
        (OLD.status = 'paid'    AND NEW.status IN ('shipped', 'cancelled'))
    ) THEN
        RAISE EXCEPTION 'invalid status change for order %: % -> %', OLD.id, OLD.status, NEW.status
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER orders_status_transition
    BEFORE UPDATE OF status ON orders
    FOR EACH ROW
    WHEN (OLD.status IS DISTINCT FROM NEW.status)        -- unchanged status: trigger not even called
    EXECUTE FUNCTION enforce_order_status_transition();
```

```sql
UPDATE orders SET status = 'pending' WHERE id = 1;     -- shipped -> pending
-- ERROR:  invalid status change for order 1: shipped -> pending
UPDATE orders SET status = 'shipped' WHERE id = 2 RETURNING id, status;     -- paid -> shipped: OK
UPDATE orders SET status = 'paid' WHERE id = 5;        -- cancelled -> paid
-- ERROR:  invalid status change for order 5: cancelled -> paid
UPDATE orders SET status = status WHERE id = 1;        -- UPDATE 1: no change, not blocked
```

A transitions table (`from_status, to_status`) checked by the trigger is the more flexible version for larger
state machines.

**6.**

```sql
CREATE FUNCTION audit_changes_only() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_diff jsonb;
BEGIN
    SELECT jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value))
    INTO v_diff
    FROM jsonb_each(to_jsonb(NEW)) n
    JOIN jsonb_each(to_jsonb(OLD)) o ON o.key = n.key
    WHERE n.value IS DISTINCT FROM o.value AND n.key <> 'updated_at';

    IF v_diff IS NOT NULL THEN                     -- jsonb_object_agg over no rows is NULL
        INSERT INTO audit_log (table_name, row_id, action, new_data)
        VALUES (TG_TABLE_NAME, NEW.id::text, TG_OP, v_diff);
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER customers_audit AFTER UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION audit_changes_only();

UPDATE customers SET country = 'Canada', full_name = 'Ben Carter Jr.' WHERE id = 2;
UPDATE customers SET country = country WHERE id = 2;          -- no-op

SELECT row_id, action, new_data AS changes FROM audit_log WHERE table_name = 'customers';
```

```text
 row_id | action |                                                  changes
--------+--------+-----------------------------------------------------------------------------------------------------------
 2      | UPDATE | {"country": {"to": "Canada", "from": "USA"}, "full_name": {"to": "Ben Carter Jr.", "from": "Ben Carter"}}
(1 row)
```

One row for the real change, none for the no-op.

**7.** Compare `OLD` and `NEW` in `WHEN` so the trigger fires only when crossing the threshold:

```sql
CREATE FUNCTION notify_low_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('low_stock',
                      json_build_object('product_id', NEW.id, 'sku', NEW.sku, 'stock', NEW.stock)::text);
    RETURN NULL;
END;
$$;

CREATE TRIGGER products_low_stock AFTER UPDATE OF stock ON products
    FOR EACH ROW
    WHEN (NEW.stock < 5 AND OLD.stock >= 5)
    EXECUTE FUNCTION notify_low_stock();

LISTEN low_stock;
UPDATE products SET stock = 4 WHERE sku = 'MN-003';
```

```text
UPDATE 1
Asynchronous notification "low_stock" with payload "{"product_id" : 3, "sku" : "MN-003", "stock" : 4}" received from server process with PID 136.
```

```sql
UPDATE products SET stock = 3 WHERE sku = 'MN-003';      -- already below 5: no notification
```

In production, the listener (a Node.js process, 11.20) might post to Slack or create a reorder task; because
`NOTIFY` is not durable, a periodic "products with stock < 5" query should back it up.

</details>

---

## Related files

- Previous: [10-JSON-and-JSONB.md](10-JSON-and-JSONB.md)
- Next: [12-Query-Optimization.md](12-Query-Optimization.md)
- Constraints first, triggers second: [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md)
- Denormalization and drift: [04-Database-Design.md § 4.9](04-Database-Design.md#49-denormalization-breaking-the-rules-on-purpose)
- Recursive CTEs (used in the cycle trigger): [07-CTEs-and-Window-Functions.md § 7.6](07-CTEs-and-Window-Functions.md#76-recursive-ctes)
- Locks, write skew and the outbox pattern: [09-Transactions.md](09-Transactions.md)
- JSONB in audit logs: [10-JSON-and-JSONB.md § 10.11](10-JSON-and-JSONB.md#1011-turning-rows-into-json)
- Calling functions and handling errors from Node.js: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Functions and triggers in migrations: [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)
- Roles, privileges and row-level security: [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)

**Sources**

- CREATE VIEW (updatable views, CHECK OPTION, security_invoker, security_barrier) — <https://www.postgresql.org/docs/17/sql-createview.html>
- Materialized views — <https://www.postgresql.org/docs/17/rules-materializedviews.html>; REFRESH — <https://www.postgresql.org/docs/17/sql-refreshmaterializedview.html>
- CREATE FUNCTION — <https://www.postgresql.org/docs/17/sql-createfunction.html>
- Function volatility categories — <https://www.postgresql.org/docs/17/xfunc-volatility.html>
- Inlining of SQL functions — <https://wiki.postgresql.org/wiki/Inlining_of_SQL_functions>
- PL/pgSQL — <https://www.postgresql.org/docs/17/plpgsql.html>; errors and messages — <https://www.postgresql.org/docs/17/plpgsql-errors-and-messages.html>
- Writing SECURITY DEFINER functions safely — <https://www.postgresql.org/docs/17/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY>
- CREATE PROCEDURE and transaction management — <https://www.postgresql.org/docs/17/plpgsql-transactions.html>
- Triggers — <https://www.postgresql.org/docs/17/triggers.html>; trigger functions in PL/pgSQL — <https://www.postgresql.org/docs/17/plpgsql-trigger.html>
- NOTIFY / LISTEN — <https://www.postgresql.org/docs/17/sql-notify.html>
- Error codes — <https://www.postgresql.org/docs/17/errcodes-appendix.html>
- pg_cron — <https://github.com/citusdata/pg_cron>
