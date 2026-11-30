# Chapter 18 — PostgreSQL Cheat Sheet

> **Goal of this chapter:** find the syntax, the safe pattern or the diagnostic query you need in seconds. Each section
> links to the chapter that explains it. **Every SQL block below was run automatically on PostgreSQL 17** against the sample
> database in [sql/18-cheatsheet.sql](sql/18-cheatsheet.sql), except blocks marked `-- not run here`.
>
> **Prerequisites:** none to use it; the other chapters to understand it.

---

## Table of contents

- [18.1 Setup](#181-setup)
- [18.2 psql](#182-psql)
- [18.3 Data types](#183-data-types)
- [18.4 Tables and constraints](#184-tables-and-constraints)
- [18.5 Reading data](#185-reading-data)
- [18.6 Writing data](#186-writing-data)
- [18.7 Joins and subqueries](#187-joins-and-subqueries)
- [18.8 CTEs and window functions](#188-ctes-and-window-functions)
- [18.9 Text, dates and NULL](#189-text-dates-and-null)
- [18.10 JSONB and arrays](#1810-jsonb-and-arrays)
- [18.11 Indexes](#1811-indexes)
- [18.12 Transactions and locks](#1812-transactions-and-locks)
- [18.13 Functions, triggers and views](#1813-functions-triggers-and-views)
- [18.14 EXPLAIN in one minute](#1814-explain-in-one-minute)
- [18.15 Node.js](#1815-nodejs)
- [18.16 Safe schema changes](#1816-safe-schema-changes)
- [18.17 Roles and security](#1817-roles-and-security)
- [18.18 Emergency queries](#1818-emergency-queries)
- [18.19 Backup and restore](#1819-backup-and-restore)
- [18.20 Error codes](#1820-error-codes)
- [18.21 MongoDB to PostgreSQL](#1821-mongodb-to-postgresql)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 18.1 Setup

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/18-cheatsheet.sql     # drops and recreates database cheat
docker exec -it pg-learn psql -U dev -d cheat
```

Connection string: `postgresql://user:password@host:5432/database?sslmode=verify-full`
(URL-encode special characters in the password: `@` is `%40`).

---

## 18.2 psql

→ [Chapter 1](01-PostgreSQL-Fundamentals.md)

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Command                    │ Shows or does                         │
╞════════════════════════════╪═══════════════════════════════════════╡
│ \l, \c db                  │ List databases, connect to one        │
├────────────────────────────┼───────────────────────────────────────┤
│ \dt, \d table, \d+ table   │ Tables, one table, with sizes and     │
│                            │ comments                              │
├────────────────────────────┼───────────────────────────────────────┤
│ \di, \dv, \df, \dn         │ Indexes, views, functions, schemas    │
├────────────────────────────┼───────────────────────────────────────┤
│ \du, \dp table             │ Roles, privileges                     │
├────────────────────────────┼───────────────────────────────────────┤
│ \x auto                    │ Expanded output when rows are wide    │
├────────────────────────────┼───────────────────────────────────────┤
│ \timing on                 │ Time of every statement               │
├────────────────────────────┼───────────────────────────────────────┤
│ \e, \i file.sql            │ Edit the query, run a file            │
├────────────────────────────┼───────────────────────────────────────┤
│ \copy t TO 'f.csv' CSV     │ Export on the client                  │
│ HEADER                     │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ \gx, \watch 2              │ Run expanded, repeat every 2 s        │
├────────────────────────────┼───────────────────────────────────────┤
│ \password role             │ Change a password safely              │
├────────────────────────────┼───────────────────────────────────────┤
│ \?, \h ALTER TABLE, \q     │ Help, SQL help, quit                  │
└────────────────────────────┴───────────────────────────────────────┘
```

---

## 18.3 Data types

→ [Chapter 3](03-Data-Types.md)

```text
┌────────────────────┬───────────────────────────┬───────────────────┐
│ Need               │ Use                       │ Avoid             │
╞════════════════════╪═══════════════════════════╪═══════════════════╡
│ Primary key        │ bigint GENERATED ALWAYS   │ serial, int       │
│                    │ AS IDENTITY, or uuid      │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Text               │ text (+ CHECK on length)  │ char(n)           │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Money              │ numeric(12,2)             │ float, money      │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Moment in time     │ timestamptz               │ timestamp         │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Calendar day       │ date                      │ timestamptz       │
├────────────────────┼───────────────────────────┼───────────────────┤
│ True / false       │ boolean                   │ 'Y' / 'N', 0 / 1  │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Fixed set of       │ text + CHECK, or enum     │ Free text         │
│ values             │                           │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Semi-structured    │ jsonb                     │ json, text        │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Short list of      │ text[] / int[]            │ Comma-separated   │
│ values             │                           │ text              │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Period             │ tstzrange, daterange      │ Two unrelated     │
│                    │                           │ columns           │
└────────────────────┴───────────────────────────┴───────────────────┘
```

---

## 18.4 Tables and constraints

→ [Chapter 4](04-Database-Design.md), [Chapter 5](05-Constraints-and-Relationships.md)

```sql
CREATE TABLE bookings (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id bigint NOT NULL REFERENCES customers (id) ON DELETE RESTRICT,
    code       text NOT NULL CONSTRAINT bookings_code_key UNIQUE,
    seats      int  NOT NULL CONSTRAINT bookings_seats_ok CHECK (seats BETWEEN 1 AND 10),
    starts_at  timestamptz NOT NULL,
    ends_at    timestamptz NOT NULL,
    minutes    int GENERATED ALWAYS AS (extract(epoch FROM ends_at - starts_at) / 60) STORED,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ends_at > starts_at)
);
CREATE INDEX ON bookings (customer_id);          -- foreign keys are NOT indexed automatically
CREATE UNIQUE INDEX bookings_one_open ON bookings (customer_id) WHERE ends_at = 'infinity';
ALTER TABLE bookings ADD COLUMN note text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD CONSTRAINT bookings_code_upper CHECK (code = upper(code));
```

```text
┌────────────────────────────────┬────────────────────────────────┐
│ ON DELETE                      │ When the parent row is deleted │
╞════════════════════════════════╪════════════════════════════════╡
│ NO ACTION (default) / RESTRICT │ Refused while children exist   │
├────────────────────────────────┼────────────────────────────────┤
│ CASCADE                        │ Children are deleted too       │
├────────────────────────────────┼────────────────────────────────┤
│ SET NULL / SET DEFAULT         │ Child column is reset          │
└────────────────────────────────┴────────────────────────────────┘
```

---

## 18.5 Reading data

→ [Chapter 2](02-SQL-Essentials.md)

Logical order: `FROM → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT`.

```sql
SELECT status, count(*) AS n, sum(total) AS revenue,
       count(*) FILTER (WHERE total > 100) AS big
FROM orders
WHERE placed_at >= '2026-11-01' AND placed_at < '2026-12-01'     -- half-open range
GROUP BY status
HAVING count(*) >= 1
ORDER BY revenue DESC NULLS LAST, status
LIMIT 10;

SELECT DISTINCT country FROM customers;
SELECT name, CASE WHEN price < 50 THEN 'cheap' WHEN price < 200 THEN 'mid' ELSE 'high' END AS band FROM products;
SELECT * FROM products WHERE name ILIKE '%key%' AND price BETWEEN 10 AND 100;

-- keyset pagination: rows after the last one seen
SELECT id, placed_at FROM orders
WHERE (placed_at, id) < ('2026-11-10 10:00+00', 3)
ORDER BY placed_at DESC, id DESC LIMIT 20;
```

---

## 18.6 Writing data

→ [Chapter 2](02-SQL-Essentials.md)

```sql
INSERT INTO products (sku, name, price) VALUES ('A-1', 'Cable', 9.99), ('A-2', 'Hub', 39.00) RETURNING id;

-- upsert
INSERT INTO products (sku, name, price) VALUES ('KB-1', 'Keyboard v2', 95)
ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, price = EXCLUDED.price
RETURNING id, name;

INSERT INTO products (sku, name, price) VALUES ('KB-1', 'x', 1) ON CONFLICT DO NOTHING;

-- atomic conditional update: 0 rows means "not enough stock"
UPDATE products SET stock = stock - 2 WHERE sku = 'MS-1' AND stock >= 2 RETURNING stock;

-- update from another table, bulk update from arrays
UPDATE orders o SET status = 'vip' FROM customers c WHERE c.id = o.customer_id AND c.country = 'IN';
UPDATE products p SET price = v.price
FROM unnest('{KB-1,MS-1}'::text[], '{80,20}'::numeric[]) AS v(sku, price) WHERE p.sku = v.sku;

DELETE FROM orders WHERE status = 'cancelled' RETURNING id;

MERGE INTO products p USING (VALUES ('KB-1', 5), ('NEW-1', 7)) AS s(sku, qty) ON p.sku = s.sku
WHEN MATCHED THEN UPDATE SET stock = p.stock + s.qty
WHEN NOT MATCHED THEN INSERT (sku, name, price, stock) VALUES (s.sku, s.sku, 0, s.qty);
```

---

## 18.7 Joins and subqueries

→ [Chapter 6](06-Joins-and-Subqueries.md)

```text
┌──────────────┬───────────────────────────────────────────┐
│ Join         │ Keeps                                     │
╞══════════════╪═══════════════════════════════════════════╡
│ JOIN (INNER) │ Only matching pairs                       │
├──────────────┼───────────────────────────────────────────┤
│ LEFT JOIN    │ All left rows; NULLs when nothing matches │
├──────────────┼───────────────────────────────────────────┤
│ FULL JOIN    │ All rows of both sides                    │
├──────────────┼───────────────────────────────────────────┤
│ CROSS JOIN   │ Every combination                         │
├──────────────┼───────────────────────────────────────────┤
│ JOIN LATERAL │ A subquery per left row (top-N per group) │
└──────────────┴───────────────────────────────────────────┘
```

```sql
SELECT c.name, count(o.id) AS orders                       -- count(o.id), not count(*)
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'paid'
GROUP BY c.id ORDER BY orders DESC;

SELECT name FROM customers c WHERE EXISTS     (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
SELECT name FROM customers c WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);

-- latest order of each customer: two ways
SELECT c.name, o.* FROM customers c
CROSS JOIN LATERAL (SELECT id, total FROM orders WHERE customer_id = c.id ORDER BY placed_at DESC LIMIT 1) o;
SELECT DISTINCT ON (customer_id) customer_id, id, total FROM orders ORDER BY customer_id, placed_at DESC;

-- one row per order with nested JSON lines (no N+1)
SELECT o.id, jsonb_agg(jsonb_build_object('sku', p.sku, 'qty', oi.quantity) ORDER BY p.sku) AS items
FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
GROUP BY o.id;

SELECT country FROM customers WHERE id < 3 UNION ALL SELECT country FROM customers WHERE id >= 3;
```

⚠️ A `WHERE` condition on the right table turns a `LEFT JOIN` into an inner join: put it in `ON`.

---

## 18.8 CTEs and window functions

→ [Chapter 7](07-CTEs-and-Window-Functions.md)

```sql
WITH monthly AS (
  SELECT date_trunc('month', placed_at, 'UTC') AS month, sum(total) AS revenue FROM orders GROUP BY 1)
SELECT month, revenue, lag(revenue) OVER w AS previous, sum(revenue) OVER w AS running
FROM monthly WINDOW w AS (ORDER BY month);

-- top 1 per group
SELECT * FROM (
  SELECT customer_id, id, total, row_number() OVER (PARTITION BY customer_id ORDER BY total DESC, id) AS rn FROM orders) t
WHERE rn = 1;

SELECT name, price, rank() OVER (ORDER BY price DESC), dense_rank() OVER (ORDER BY price DESC),
       round(100 * price / sum(price) OVER (), 1) AS pct FROM products;

-- moving average of the last 3 rows
SELECT id, avg(total) OVER (ORDER BY placed_at ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) FROM orders;

-- recursive: everybody referred by customer 1, directly or not
WITH RECURSIVE tree AS (
  SELECT id, name, 0 AS depth FROM customers WHERE id = 1
  UNION ALL
  SELECT c.id, c.name, t.depth + 1 FROM customers c JOIN tree t ON c.referred_by = t.id)
SELECT * FROM tree;

-- data-modifying CTE: move rows
WITH gone AS (DELETE FROM jobs RETURNING *) SELECT count(*) FROM gone;
```

---

## 18.9 Text, dates and NULL

→ [Chapter 2](02-SQL-Essentials.md), [Chapter 3](03-Data-Types.md)

```sql
SELECT lower('ABC'), trim('  x '), length('héllo'), left('abcdef', 3), replace('a-b', '-', '_'),
       split_part('a@b.com', '@', 2), format('%s has %s', 'Asha', 3), 'a' || 'b', concat_ws(', ', 'a', NULL, 'b');
SELECT 'abc123' ~ '\d+', regexp_replace('a1b22', '\d+', '#', 'g'), string_to_array('a,b', ',');
SELECT string_agg(name, ', ' ORDER BY name) FROM products;

SELECT now(), current_date, now() - interval '7 days', date_trunc('day', now(), 'UTC'),
       extract(year FROM now()), age('2026-11-30', '2026-01-15'), to_char(now(), 'YYYY-MM-DD HH24:MI');
SELECT '2026-11-30 10:00+00'::timestamptz AT TIME ZONE 'Asia/Kolkata';
SELECT day::date FROM generate_series('2026-11-01'::timestamp, '2026-11-03', '1 day') AS day;

SELECT coalesce(NULL, 'default'), nullif(0, 0), NULL IS NULL, 1 IS DISTINCT FROM NULL, round(2.345, 2), 7 / 2, 7 / 2.0;
```

⚠️ `x = NULL` is never true. `NOT IN (subquery)` returns nothing if the subquery contains a NULL: use `NOT EXISTS`.

---

## 18.10 JSONB and arrays

→ [Chapter 10](10-JSON-and-JSONB.md)

```text
┌───────────┬─────────────────────────────────────┐
│ Operator  │ Meaning                             │
╞═══════════╪═════════════════════════════════════╡
│ -> / ->>  │ Value as jsonb / as text            │
├───────────┼─────────────────────────────────────┤
│ #> / #>>  │ By path: attrs #>> '{a,b}'          │
├───────────┼─────────────────────────────────────┤
│ @>        │ Contains (GIN indexable)            │
├───────────┼─────────────────────────────────────┤
│ ?, ?|, ?& │ Has key, any key, all keys          │
├───────────┼─────────────────────────────────────┤
│ ||, -, #- │ Merge, remove key, remove path      │
├───────────┼─────────────────────────────────────┤
│ @?, @@    │ JSONPath exists, JSONPath predicate │
└───────────┴─────────────────────────────────────┘
```

```sql
SELECT attrs->>'color', (attrs->>'wireless')::boolean, attrs #>> '{ports,0}' FROM products;
SELECT name FROM products WHERE attrs @> '{"color": "black"}';
SELECT name FROM products WHERE attrs ? 'ports' AND attrs @? '$.ports[*] ? (@ == "usb-c")';
UPDATE products SET attrs = attrs || '{"new": 1}' WHERE id = 1;
UPDATE products SET attrs = jsonb_set(attrs, '{color}', '"red"') WHERE id = 1;
UPDATE products SET attrs = attrs - 'new' WHERE id = 1;
SELECT key, value FROM products, jsonb_each_text(attrs) WHERE id = 2;
SELECT p.name, port FROM products p, jsonb_array_elements_text(p.attrs->'ports') AS port WHERE p.attrs ? 'ports';

SELECT name FROM products WHERE 'input' = ANY (tags);          -- cannot use a GIN index
SELECT name FROM products WHERE tags @> '{input}';             -- can
SELECT tags[1], cardinality(tags), array_append(tags, 'new') FROM products;
SELECT t.tag, count(*) FROM products, unnest(tags) AS t(tag) GROUP BY t.tag;
```

---

## 18.11 Indexes

→ [Chapter 8](08-Indexes.md)

```sql
CREATE INDEX ON orders (customer_id, placed_at DESC);                    -- equality first, then range / sort
CREATE INDEX ON orders (placed_at) WHERE status = 'pending';             -- partial
CREATE INDEX ON customers (lower(email));                                -- expression
CREATE INDEX ON orders (customer_id) INCLUDE (total);                    -- covering
CREATE INDEX ON products USING gin (attrs jsonb_path_ops);               -- jsonb @>
CREATE INDEX ON products USING gin (tags);                               -- array @>
CREATE INDEX ON products USING gin (name gin_trgm_ops);                  -- ILIKE '%x%' (pg_trgm)
CREATE INDEX ON orders USING brin (placed_at);                           -- huge, append-only
```

```sql
-- not run here: cannot run inside a transaction
CREATE INDEX CONCURRENTLY orders_status_idx ON orders (status);
REINDEX INDEX CONCURRENTLY orders_status_idx;
DROP INDEX CONCURRENTLY orders_status_idx;
```

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Why is my index not used?          │ Fix                           │
╞════════════════════════════════════╪═══════════════════════════════╡
│ Function on the column:            │ Expression index              │
│ lower(email) = ...                 │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ Leading column missing in WHERE    │ Other column order, or        │
│                                    │ another index                 │
├────────────────────────────────────┼───────────────────────────────┤
│ LIKE '%x%'                         │ Trigram GIN index             │
├────────────────────────────────────┼───────────────────────────────┤
│ Type mismatch or cast on the       │ Cast the value, not the       │
│ column                             │ column                        │
├────────────────────────────────────┼───────────────────────────────┤
│ Query reads much of the table      │ Nothing: a sequential scan is │
│                                    │ right                         │
├────────────────────────────────────┼───────────────────────────────┤
│ Stale statistics                   │ ANALYZE table                 │
├────────────────────────────────────┼───────────────────────────────┤
│ ORDER BY NULLS order differs       │ Match NULLS FIRST / LAST in   │
│                                    │ the index                     │
├────────────────────────────────────┼───────────────────────────────┤
│ Table is tiny                      │ Nothing                       │
└────────────────────────────────────┴───────────────────────────────┘
```

---

## 18.12 Transactions and locks

→ [Chapter 9](09-Transactions.md)

```sql
-- not run here: manages its own transaction
BEGIN;
SAVEPOINT a;
UPDATE products SET stock = stock - 1 WHERE id = 1;
ROLLBACK TO a;
COMMIT;                                            -- or ROLLBACK;
BEGIN ISOLATION LEVEL REPEATABLE READ;             -- or SERIALIZABLE (retry on 40001)
ROLLBACK;
```

```sql
SELECT * FROM products WHERE id IN (1, 2) ORDER BY id FOR UPDATE;             -- lock, consistent order
SELECT * FROM products WHERE id = 1 FOR UPDATE NOWAIT;                        -- error instead of waiting
SELECT pg_try_advisory_xact_lock(42);                                         -- one worker at a time
SET LOCAL lock_timeout = '5s';

-- job queue
UPDATE jobs SET done_at = now()
WHERE id = (SELECT id FROM jobs WHERE done_at IS NULL ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
RETURNING id, payload;
```

```text
┌──────────────────┬───────────────────────┬─────────────────────────┐
│ Isolation level  │ Prevents              │ Your duty               │
╞══════════════════╪═══════════════════════╪═════════════════════════╡
│ READ COMMITTED   │ Dirty reads           │ Each statement sees new │
│ (default)        │                       │ data: lock or use       │
│                  │                       │ atomic updates          │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ REPEATABLE READ  │ + changing reads,     │ Retry 40001             │
│                  │ phantoms, lost        │                         │
│                  │ updates (error)       │                         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ SERIALIZABLE     │ + write skew          │ Retry 40001             │
└──────────────────┴───────────────────────┴─────────────────────────┘
```

---

## 18.13 Functions, triggers and views

→ [Chapter 11](11-Functions-and-Triggers.md)

```sql
CREATE FUNCTION total_spent(p_customer bigint) RETURNS numeric LANGUAGE sql STABLE
RETURN (SELECT coalesce(sum(total), 0) FROM orders WHERE customer_id = p_customer AND status = 'paid');
SELECT name, total_spent(id) FROM customers;

ALTER TABLE products ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END $$;
CREATE TRIGGER products_updated BEFORE UPDATE ON products
    FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*) EXECUTE FUNCTION set_updated_at();

CREATE VIEW paid_orders WITH (security_invoker = true) AS SELECT * FROM orders WHERE status = 'paid';

CREATE MATERIALIZED VIEW revenue AS SELECT customer_id, sum(total) AS total FROM orders GROUP BY 1;
CREATE UNIQUE INDEX ON revenue (customer_id);
REFRESH MATERIALIZED VIEW CONCURRENTLY revenue;

DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM customers WHERE id = 1) THEN RAISE EXCEPTION 'missing' USING ERRCODE = 'P0002'; END IF;
END $$;
```

---

## 18.14 EXPLAIN in one minute

→ [Chapter 12](12-Query-Optimization.md)

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 1;       -- really runs the statement!
ANALYZE orders;
```

Read inside out, and look for:

```text
┌───────────────────────┬───────────────────┬────────────────────────┐
│ Sign                  │ Likely meaning    │ Try                    │
╞═══════════════════════╪═══════════════════╪════════════════════════╡
│ Seq Scan + large Rows │ Missing index     │ Index on the filter    │
│ Removed by Filter     │                   │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Estimated rows far    │ Bad statistics    │ ANALYZE, CREATE        │
│ from actual           │                   │ STATISTICS             │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Nested Loop with huge │ Underestimated    │ Fix estimate; rewrite  │
│ loops                 │ rows              │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Sort Method: external │ work_mem too      │ Index order, or SET    │
│ merge                 │ small             │ LOCAL work_mem         │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Heap Fetches high     │ Visibility map    │ VACUUM                 │
│                       │ stale             │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Fast in psql, slow in │ N+1, or a generic │ Count queries;         │
│ the app               │ plan              │ plan_cache_mode        │
└───────────────────────┴───────────────────┴────────────────────────┘
```

---

## 18.15 Node.js

→ [Chapter 13](13-PostgreSQL-with-Node.js.md), [Chapter 14](14-ORM-and-Migrations.md)

```ts
import pg from 'pg';

pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number.parseInt(v, 10));   // ids below 2^53
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);                        // keep 'YYYY-MM-DD'
export const pool = new pg.Pool({                                                // ONE per process
  connectionString: process.env.DATABASE_URL, max: 10, connectionTimeoutMillis: 2000,
  statement_timeout: 10_000, idle_in_transaction_session_timeout: 30_000,
});
pool.on('error', console.error);                                                 // or Node may crash

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(c);                                                     // use c, never pool, inside
      await c.query('COMMIT');
      return r;
    } catch (e: any) {
      await c.query('ROLLBACK').catch(() => {});
      if (!['40001', '40P01'].includes(e?.code) || i >= attempts) throw e;
    } finally { c.release(); }
  }
}
```

```ts
await pool.query('SELECT id, name FROM customers WHERE email = $1', [email]);     // always parameters
await pool.query('SELECT id FROM products WHERE id = ANY($1) ORDER BY id', [[1, 2, 3]]);
await pool.query('UPDATE products SET attrs = $1 WHERE id = $2', [{ color: 'red' }, 1]);
await pool.query('SELECT name FROM products WHERE name ILIKE $1', ['%' + q.replace(/[\\%_]/g, '\\$&') + '%']);
const SORT: Record<string, string> = { price: 'price, id', name: 'name, id' };    // identifiers: whitelist
await pool.query(`SELECT id FROM products ORDER BY ${Object.hasOwn(SORT, s) ? SORT[s] : 'id'}`);
```

```text
┌─────────────────┬─────────────────────┬────────────────────────────┐
│ PostgreSQL      │ Default in pg       │ Note                       │
╞═════════════════╪═════════════════════╪════════════════════════════╡
│ bigint,         │ string              │ Parser above, or ::int     │
│ count(*)        │                     │                            │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ numeric         │ string              │ Keep it: exact             │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ date            │ Date at local       │ Parser above               │
│                 │ midnight            │                            │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ timestamptz     │ Date                │ Fine                       │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ jsonb           │ parsed value        │ Arrays: pass               │
│                 │                     │ JSON.stringify(x)          │
├─────────────────┼─────────────────────┼────────────────────────────┤
│ text[]          │ array               │ Pass a JS array            │
└─────────────────┴─────────────────────┴────────────────────────────┘
```

---

## 18.16 Safe schema changes

→ [Chapter 14](14-ORM-and-Migrations.md)

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Change                │ Safe way on a live table                   │
╞═══════════════════════╪════════════════════════════════════════════╡
│ Add column            │ Nullable, or with a constant default       │
├───────────────────────┼────────────────────────────────────────────┤
│ Add NOT NULL          │ CHECK (x IS NOT NULL) NOT VALID, VALIDATE, │
│                       │ SET NOT NULL, drop CHECK                   │
├───────────────────────┼────────────────────────────────────────────┤
│ Add foreign key /     │ ADD ... NOT VALID, then VALIDATE           │
│ CHECK                 │ CONSTRAINT                                 │
├───────────────────────┼────────────────────────────────────────────┤
│ Add index / unique    │ CREATE [UNIQUE] INDEX CONCURRENTLY, then   │
│ constraint            │ ADD ... USING INDEX                        │
├───────────────────────┼────────────────────────────────────────────┤
│ Rename / change type  │ Expand and contract over several releases  │
├───────────────────────┼────────────────────────────────────────────┤
│ Backfill              │ Batches of a few thousand rows             │
├───────────────────────┼────────────────────────────────────────────┤
│ Anything              │ SET lock_timeout first                     │
└───────────────────────┴────────────────────────────────────────────┘
```

```sql
SET LOCAL lock_timeout = '5s';
ALTER TABLE orders ADD COLUMN note text;
UPDATE orders SET note = '' WHERE id IN (SELECT id FROM orders WHERE note IS NULL ORDER BY id LIMIT 1000);
ALTER TABLE orders ADD CONSTRAINT orders_note_present CHECK (note IS NOT NULL) NOT VALID;
ALTER TABLE orders VALIDATE CONSTRAINT orders_note_present;
ALTER TABLE orders ALTER COLUMN note SET NOT NULL;
ALTER TABLE orders DROP CONSTRAINT orders_note_present;
```

(In production, run these as **separate** transactions, so that no lock is held during the validation or the backfill.)

---

## 18.17 Roles and security

→ [Chapter 15](15-Production-Database-Engineering.md), [Chapter 16](16-Backup-Security-and-Monitoring.md)

```sql
CREATE ROLE cheat_owner NOLOGIN;
CREATE ROLE cheat_api LOGIN PASSWORD 'example-only' CONNECTION LIMIT 20;
CREATE SCHEMA app AUTHORIZATION cheat_owner;
GRANT USAGE ON SCHEMA app TO cheat_api;
ALTER DEFAULT PRIVILEGES FOR ROLE cheat_owner IN SCHEMA app GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cheat_api;
ALTER ROLE cheat_api SET statement_timeout = '5s';
REVOKE ALL ON SCHEMA public FROM PUBLIC;

SET LOCAL ROLE cheat_owner;                                   -- create objects as the owner
CREATE TABLE app.notes (id bigint GENERATED ALWAYS AS IDENTITY, tenant_id int NOT NULL, body text);
ALTER TABLE app.notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON app.notes
    USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::int)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::int);
SET LOCAL ROLE cheat_api;
SELECT set_config('app.tenant_id', '1', true);                -- true = only this transaction
INSERT INTO app.notes (tenant_id, body) VALUES (1, 'mine');
SELECT count(*) FROM app.notes;
```

- App role: not a superuser, not the owner. TLS with `verify-full`. Passwords with `scram-sha-256`.
- `SECURITY DEFINER` functions: `SET search_path = pg_catalog, app, pg_temp` and `REVOKE EXECUTE ... FROM PUBLIC`.

---

## 18.18 Emergency queries

→ [Chapter 16](16-Backup-Security-and-Monitoring.md), full version: [sql/16-health-check.sql](sql/16-health-check.sql)

```sql
-- what is running, longest first
SELECT pid, usename, state, wait_event_type, now() - xact_start AS xact_age, left(query, 60) AS query
FROM pg_stat_activity WHERE state <> 'idle' AND pid <> pg_backend_pid() ORDER BY xact_start;

-- who blocks whom
SELECT pid, pg_blocking_pids(pid) AS blocked_by, left(query, 60) AS query
FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;

-- connections against the limit
SELECT count(*), current_setting('max_connections') FROM pg_stat_activity WHERE backend_type = 'client backend';

-- sizes, dead rows, unused indexes
SELECT relname, pg_size_pretty(pg_total_relation_size(relid)) AS size, n_dead_tup, last_autovacuum
FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 10;
SELECT indexrelname, idx_scan FROM pg_stat_user_indexes WHERE idx_scan = 0;

-- replication slots holding WAL; archiving; transaction id age
SELECT slot_name, active, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) FROM pg_replication_slots;
SELECT failed_count, last_failed_time, last_archived_time FROM pg_stat_archiver;
SELECT datname, age(datfrozenxid) FROM pg_database ORDER BY 2 DESC;
```

```sql
-- not run here: needs a real pid, or the extension preloaded
SELECT pg_cancel_backend(12345);          -- stop the query (useless if idle in transaction)
SELECT pg_terminate_backend(12345);       -- end the session, release its locks
SELECT calls, total_exec_time, mean_exec_time, query FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 5;
```

---

## 18.19 Backup and restore

→ [Chapter 16](16-Backup-Security-and-Monitoring.md)

```bash
pg_dump -Fc --create -f shop.dump shop              # one database, with its own privileges
pg_dumpall --globals-only > globals.sql             # roles: pg_dump does not include them
psql -d postgres -f globals.sql
pg_restore --create -d postgres -j 4 shop.dump
pg_restore -t orders -d shop shop.dump              # one table + data, WITHOUT indexes or primary key
pg_basebackup -D /backups/base -X stream -c fast    # physical; + WAL archive = point-in-time recovery
```

A replica is not a backup. A backup that was never restored is not a backup either.

---

## 18.20 Error codes

→ [Chapter 13](13-PostgreSQL-with-Node.js.md)

```text
┌───────────────┬────────────────────────────┬──────────────────┐
│ Code          │ Meaning                    │ Typical response │
╞═══════════════╪════════════════════════════╪══════════════════╡
│ 23505         │ Unique violation           │ 409              │
├───────────────┼────────────────────────────┼──────────────────┤
│ 23503         │ Foreign key violation      │ 409 or 422       │
├───────────────┼────────────────────────────┼──────────────────┤
│ 23502         │ NOT NULL violation         │ 422              │
├───────────────┼────────────────────────────┼──────────────────┤
│ 23514         │ CHECK violation            │ 422              │
├───────────────┼────────────────────────────┼──────────────────┤
│ 22P02         │ Invalid text for a type    │ 400              │
├───────────────┼────────────────────────────┼──────────────────┤
│ 22021         │ Invalid character (NUL)    │ 400              │
├───────────────┼────────────────────────────┼──────────────────┤
│ 40001         │ Serialization failure      │ Retry            │
├───────────────┼────────────────────────────┼──────────────────┤
│ 40P01         │ Deadlock                   │ Retry            │
├───────────────┼────────────────────────────┼──────────────────┤
│ 55P03         │ Lock not available         │ Retry or 503     │
├───────────────┼────────────────────────────┼──────────────────┤
│ 57014         │ Query cancelled (timeout)  │ 503              │
├───────────────┼────────────────────────────┼──────────────────┤
│ 53300         │ Too many connections       │ 503; pool        │
├───────────────┼────────────────────────────┼──────────────────┤
│ 42501         │ Insufficient privilege     │ Bug: 500         │
├───────────────┼────────────────────────────┼──────────────────┤
│ 42P01 / 42703 │ Unknown table / column     │ Bug: 500         │
├───────────────┼────────────────────────────┼──────────────────┤
│ 25P02         │ Transaction already failed │ ROLLBACK first   │
└───────────────┴────────────────────────────┴──────────────────┘
```

---

## 18.21 MongoDB to PostgreSQL

🍃

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ MongoDB                     │ PostgreSQL                           │
╞═════════════════════════════╪══════════════════════════════════════╡
│ find({ a: 1 }, { b: 1 })    │ SELECT b FROM t WHERE a = 1          │
├─────────────────────────────┼──────────────────────────────────────┤
│ insertOne                   │ INSERT ... RETURNING *               │
├─────────────────────────────┼──────────────────────────────────────┤
│ updateOne with $set         │ UPDATE ... SET                       │
├─────────────────────────────┼──────────────────────────────────────┤
│ updateOne with upsert       │ INSERT ... ON CONFLICT DO UPDATE     │
├─────────────────────────────┼──────────────────────────────────────┤
│ $inc                        │ SET n = n + 1                        │
├─────────────────────────────┼──────────────────────────────────────┤
│ $push to an array           │ array_append, or a child table       │
├─────────────────────────────┼──────────────────────────────────────┤
│ $in: [...]                  │ = ANY($1)                            │
├─────────────────────────────┼──────────────────────────────────────┤
│ $exists                     │ IS NOT NULL, or attrs ? 'key'        │
├─────────────────────────────┼──────────────────────────────────────┤
│ $lookup                     │ JOIN                                 │
├─────────────────────────────┼──────────────────────────────────────┤
│ $unwind                     │ unnest / jsonb_array_elements        │
├─────────────────────────────┼──────────────────────────────────────┤
│ $group, $match after it     │ GROUP BY, HAVING                     │
├─────────────────────────────┼──────────────────────────────────────┤
│ $facet, $setWindowFields    │ FILTER, window functions             │
├─────────────────────────────┼──────────────────────────────────────┤
│ $graphLookup                │ WITH RECURSIVE                       │
├─────────────────────────────┼──────────────────────────────────────┤
│ createIndex({ a: 1, b: -1   │ CREATE INDEX ON t (a, b DESC)        │
│ })                          │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ TTL index                   │ Scheduled DELETE, or drop a          │
│                             │ partition                            │
├─────────────────────────────┼──────────────────────────────────────┤
│ explain('executionStats')   │ EXPLAIN (ANALYZE, BUFFERS)           │
├─────────────────────────────┼──────────────────────────────────────┤
│ session.withTransaction     │ BEGIN ... COMMIT on one client       │
├─────────────────────────────┼──────────────────────────────────────┤
│ Change streams              │ Outbox, LISTEN / NOTIFY, logical     │
│                             │ replication                          │
└─────────────────────────────┴──────────────────────────────────────┘
```

---

## Common mistakes

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Mistake                         │ Fix                              │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Building SQL by concatenation   │ $1 parameters; whitelist         │
│                                 │ identifiers                      │
├─────────────────────────────────┼──────────────────────────────────┤
│ Read, compute in JS, write back │ Atomic UPDATE, FOR UPDATE, or    │
│                                 │ SERIALIZABLE + retry             │
├─────────────────────────────────┼──────────────────────────────────┤
│ BEGIN through pool.query        │ One client for the whole         │
│                                 │ transaction                      │
├─────────────────────────────────┼──────────────────────────────────┤
│ float for money, timestamp      │ numeric, timestamptz             │
│ without time zone               │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ NOT IN with NULLs               │ NOT EXISTS                       │
├─────────────────────────────────┼──────────────────────────────────┤
│ OFFSET on deep pages            │ Keyset pagination                │
├─────────────────────────────────┼──────────────────────────────────┤
│ BETWEEN for timestamps          │ Half-open range >= and <         │
├─────────────────────────────────┼──────────────────────────────────┤
│ No index on foreign keys        │ Create one                       │
├─────────────────────────────────┼──────────────────────────────────┤
│ Queries in a loop               │ JOIN, = ANY, jsonb_agg           │
├─────────────────────────────────┼──────────────────────────────────┤
│ UPDATE or DELETE without WHERE  │ BEGIN first, check the row count │
├─────────────────────────────────┼──────────────────────────────────┤
│ EXPLAIN ANALYZE on a write      │ It really writes: BEGIN ...      │
│                                 │ ROLLBACK                         │
└─────────────────────────────────┴──────────────────────────────────┘
```

---

## Best practices

1. Put every rule you can into constraints.
2. One pool per process; parameters always; timeouts on roles.
3. Measure (`pg_stat_statements`, `EXPLAIN (ANALYZE, BUFFERS)`) before and after every optimization.
4. Short transactions, consistent lock order, retries for 40001 and 40P01.
5. Migrations in version control, with `lock_timeout`, in small backward-compatible steps.
6. Least privilege for every role; test as the role the application uses.
7. Backups that are restored regularly; alerts on disk, slots, archiving and blocking.

---

## Key takeaways

- The database can guarantee what the application can only hope for: constraints, atomic updates, locks.
- READ COMMITTED gives every **statement** a new snapshot; read once or lock.
- Most slow queries need a better query or one index, not a bigger server.
- If you remember only five things: parameters, constraints, `timestamptz` + `numeric`, one client per transaction,
  tested backups.

---

## Practical exercise

Use the `cheat` database, and answer without looking anything up. Then check.

1. Customers with their number of **paid** orders and total spent, including customers without orders.
2. The most expensive order of each customer (one row each).
3. Products tagged `input` **and** wireless, using conditions that a GIN index can serve.
4. Sell 2 monitors only if there are at least 2, in one statement; run it twice. What tells you the result?
5. Insert product `KB-1` with price 79.00, or update the price if it exists.

<details>
<summary><strong>Show solutions</strong></summary>

```sql
-- 1
SELECT c.name, count(o.id) AS orders, coalesce(sum(o.total), 0) AS spent
FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'paid'
GROUP BY c.id ORDER BY c.id;
-- 2
SELECT DISTINCT ON (customer_id) customer_id, id, total FROM orders ORDER BY customer_id, total DESC, id;
-- 3
SELECT name FROM products WHERE tags @> '{input}' AND attrs @> '{"wireless": true}';
-- 4
UPDATE products SET stock = stock - 2 WHERE sku = 'MN-1' AND stock >= 2 RETURNING stock;
UPDATE products SET stock = stock - 2 WHERE sku = 'MN-1' AND stock >= 2 RETURNING stock;
-- 5
INSERT INTO products (sku, name, price) VALUES ('KB-1', 'Keyboard', 79.00)
ON CONFLICT (sku) DO UPDATE SET price = EXCLUDED.price RETURNING sku, price;
```

```text
name  | orders | spent  
-------+--------+--------
 Asha  |      2 | 393.49
 Ben   |      1 |  24.50
 Chloe |      0 |      0
 Dev   |      0 |      0
(4 rows)

 customer_id | id | total  
-------------+----+--------
           1 |  2 | 279.00
           2 |  3 |  24.50
           3 |  4 |  89.99
(3 rows)

 name  
-------
 Mouse
(1 row)

 stock 
-------
     0
(1 row)

UPDATE 1
 stock 
-------
(0 rows)

UPDATE 0
 sku  | price 
------+-------
 KB-1 | 79.00
(1 row)

INSERT 0 1
```

In 4, the row count tells you: 1 row the first time (stock 0 left), 0 rows the second time, so nothing was sold.

</details>

---

## Related files

- Previous: [17-Real-World-Database-Project.md](17-Real-World-Database-Project.md)
- Index and roadmap: [00-README.md](00-README.md)
- Sample data: [sql/18-cheatsheet.sql](sql/18-cheatsheet.sql)

**Sources**

- PostgreSQL 17 documentation — <https://www.postgresql.org/docs/17/index.html>
- SQL commands — <https://www.postgresql.org/docs/17/sql-commands.html>
- Functions and operators — <https://www.postgresql.org/docs/17/functions.html>
- Error codes — <https://www.postgresql.org/docs/17/errcodes-appendix.html>
- psql — <https://www.postgresql.org/docs/17/app-psql.html>
- node-postgres — <https://node-postgres.com/>
