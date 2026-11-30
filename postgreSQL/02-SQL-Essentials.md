# Chapter 2 — SQL Essentials

> **Goal of this chapter:** become fluent in everyday SQL: reading data with `SELECT`,
> filtering with `WHERE`, sorting and paginating, removing duplicates, handling `NULL` correctly,
> summarizing with aggregate functions, `GROUP BY` and `HAVING`, adding logic with `CASE`, and
> safely changing data with `INSERT`, `UPDATE` and `DELETE`. These statements are roughly 90% of
> the SQL you will write in a real application.
>
> **Prerequisites:** [01-PostgreSQL-Fundamentals.md](01-PostgreSQL-Fundamentals.md).
> **Next:** [03-Data-Types.md](03-Data-Types.md)

---

## Table of contents

**Setup**
- [2.1 The sample database for this chapter](#21-the-sample-database-for-this-chapter)

**Part A — Reading data**
- [2.2 SELECT basics](#22-select-basics)
- [2.3 Aliases](#23-aliases)
- [2.4 Filtering rows with WHERE](#24-filtering-rows-with-where)
- [2.5 Operators and expressions](#25-operators-and-expressions)
- [2.6 NULL handling](#26-null-handling)
- [2.7 Sorting with ORDER BY](#27-sorting-with-order-by)
- [2.8 LIMIT, OFFSET and pagination](#28-limit-offset-and-pagination)
- [2.9 DISTINCT and DISTINCT ON](#29-distinct-and-distinct-on)

**Part B — Summarizing data**
- [2.10 Aggregate functions](#210-aggregate-functions)
- [2.11 GROUP BY](#211-group-by)
- [2.12 HAVING](#212-having)
- [2.13 CASE expressions](#213-case-expressions)
- [2.14 The logical order of a SELECT](#214-the-logical-order-of-a-select)

**Part C — Changing data**
- [2.15 INSERT](#215-insert)
- [2.16 UPDATE](#216-update)
- [2.17 DELETE and TRUNCATE](#217-delete-and-truncate)
- [2.18 Writing data safely](#218-writing-data-safely)

**Wrap-up**
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 2.1 The sample database for this chapter

🟢 **Essential**

Every example in this chapter runs against a small online shop with three tables:

```mermaid
erDiagram
    customers ||--o{ orders : places
    customers {
        bigint id PK
        text email UK
        text full_name
        text country
        text city "nullable"
        text phone "nullable"
        timestamptz signed_up_at
    }
    orders {
        bigint id PK
        bigint customer_id FK
        text status "pending, shipped, delivered, cancelled"
        numeric total
        text coupon_code "nullable"
        timestamptz placed_at
        timestamptz shipped_at "nullable"
    }
    products {
        bigint id PK
        text sku UK
        text name
        text category
        numeric price
        integer stock
        boolean is_active
        numeric rating "nullable"
    }
```

`products` is not linked to `orders` yet. Order line items arrive in chapter 4, and joins in
chapter 6. In this chapter we mostly query **one table at a time**.

### Load the data

The full script is saved as [sql/02-sample-data.sql](sql/02-sample-data.sql). From the
`postgreSQL/` folder, with the Docker container from [00-README.md § 6](00-README.md#6-set-up-a-practice-environment-5-minutes):

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/02-sample-data.sql   # load / reset
docker exec -it pg-learn psql -U dev -d sql_essentials                  # connect
```

Then, inside psql, make NULLs visible (explained in 2.6):

```sql
\pset null '(null)'
```

> ⚠️ **Part C changes the data.** Outputs in Parts A and B assume the original data. If you have
> already run the `INSERT` / `UPDATE` / `DELETE` examples, reload the script to get the same
> results as these notes.

<details>
<summary><strong>Show the full sample-data script</strong></summary>

```sql
DROP DATABASE IF EXISTS sql_essentials;
CREATE DATABASE sql_essentials;
\c sql_essentials

CREATE TABLE customers (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email         text        NOT NULL UNIQUE,
    full_name     text        NOT NULL,
    country       text        NOT NULL,
    city          text,
    phone         text,
    signed_up_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku         text          NOT NULL UNIQUE,
    name        text          NOT NULL,
    category    text          NOT NULL,
    price       numeric(10,2) NOT NULL CHECK (price >= 0),
    stock       integer       NOT NULL DEFAULT 0 CHECK (stock >= 0),
    is_active   boolean       NOT NULL DEFAULT true,
    rating      numeric(2,1)  CHECK (rating BETWEEN 1 AND 5)
);

CREATE TABLE orders (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id  bigint        NOT NULL REFERENCES customers(id),
    status       text          NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'shipped', 'delivered', 'cancelled')),
    total        numeric(10,2) NOT NULL CHECK (total >= 0),
    coupon_code  text,
    placed_at    timestamptz   NOT NULL DEFAULT now(),
    shipped_at   timestamptz
);

INSERT INTO customers (email, full_name, country, city, phone, signed_up_at) VALUES
    ('asha@example.com',   'Asha Rao',    'India',     'Bengaluru', '+91-98450-00001',  '2025-01-15 10:00+00'),
    ('ben@example.com',    'Ben Carter',  'USA',       'Austin',    NULL,               '2025-02-03 16:30+00'),
    ('chen@example.com',   'Chen Li',     'Singapore', NULL,        NULL,               '2025-03-22 08:45+00'),
    ('dina@example.com',   'Dina Shah',   'India',     'Mumbai',    '+91-98200-00004',  '2025-06-10 12:00+00'),
    ('eli@example.com',    'Eli Novak',   'Germany',   'Berlin',    NULL,               '2025-09-01 09:15+00'),
    ('fatima@example.com', 'Fatima Khan', 'UAE',       'Dubai',     '+971-50-000-0006', '2026-01-20 18:20+00');

INSERT INTO products (sku, name, category, price, stock, is_active, rating) VALUES
    ('KB-001', 'Mechanical Keyboard', 'Electronics', 89.99,  25,  true,  4.6),
    ('MS-002', 'Wireless Mouse',      'Electronics', 24.50,  120, true,  4.3),
    ('MN-003', '27-inch Monitor',     'Electronics', 279.00, 8,   true,  4.8),
    ('DK-004', 'Standing Desk',       'Furniture',   449.00, 0,   true,  4.5),
    ('CH-005', 'Ergonomic Chair',     'Furniture',   329.00, 5,   true,  NULL),
    ('LP-006', 'Laptop Stand',        'Accessories', 39.99,  60,  true,  4.1),
    ('CB-007', 'USB-C Cable',         'Accessories', 9.99,   500, true,  3.9),
    ('WC-008', 'HD Webcam',           'Electronics', 59.00,  0,   false, 3.2),
    ('NB-009', 'Notebook Set',        'Stationery',  12.00,  200, true,  NULL),
    ('LM-010', 'Desk Lamp',           'Furniture',   45.00,  30,  true,  4.4);

INSERT INTO orders (customer_id, status, total, coupon_code, placed_at, shipped_at) VALUES
    (1, 'delivered', 114.49, NULL,          '2026-09-05 10:15+00', '2026-09-06 09:00+00'),
    (1, 'delivered', 279.00, 'WELCOME10',   '2026-10-12 18:40+00', '2026-10-13 11:20+00'),
    (2, 'shipped',   449.00, NULL,          '2026-11-02 09:05+00', '2026-11-03 15:00+00'),
    (2, 'cancelled', 24.50,  NULL,          '2026-11-04 14:22+00', NULL),
    (3, 'delivered', 49.98,  NULL,          '2026-10-20 08:00+00', '2026-10-21 10:30+00'),
    (4, 'pending',   329.00, 'BLACKFRIDAY', '2026-11-25 20:10+00', NULL),
    (4, 'delivered', 89.99,  NULL,          '2026-08-14 11:30+00', '2026-08-15 08:10+00'),
    (4, 'shipped',   57.00,  'BLACKFRIDAY', '2026-11-20 16:45+00', '2026-11-21 12:00+00'),
    (5, 'pending',   9.99,   NULL,          '2026-11-27 07:55+00', NULL),
    (1, 'shipped',   45.00,  NULL,          '2026-11-18 13:00+00', '2026-11-19 17:45+00');
```

</details>

Key facts about the data (useful for checking your results):

```text
┌───────────┬──────┬─────────────────────────────────────────────────┐
│ Table     │ Rows │ Things to notice                                │
╞═══════════╪══════╪═════════════════════════════════════════════════╡
│ customers │ 6    │ Chen has no city; only Asha, Dina and Fatima    │
│           │      │ have a phone; Fatima has no orders              │
├───────────┼──────┼─────────────────────────────────────────────────┤
│ products  │ 10   │ HD Webcam is inactive; Standing Desk and HD     │
│           │      │ Webcam have 0 stock; 2 products have no rating  │
├───────────┼──────┼─────────────────────────────────────────────────┤
│ orders    │ 10   │ 1 cancelled, 2 pending; 3 orders used a coupon; │
│           │      │ timestamps are in UTC                           │
└───────────┴──────┴─────────────────────────────────────────────────┘
```

---

# Part A — Reading data

## 2.2 SELECT basics

🟢 **Essential**

### Syntax

```sql
SELECT column1, column2, expression AS alias
FROM table_name
[ WHERE condition ]
[ ORDER BY ... ]
[ LIMIT n ];
```

Only `SELECT` is mandatory; everything else is optional, but when present the clauses must appear
in this order: `SELECT → FROM → WHERE → GROUP BY → HAVING → ORDER BY → LIMIT / OFFSET`.

### Selecting all columns, or only some

```sql
SELECT * FROM products LIMIT 3;
```

```text
 id |  sku   |        name         |  category   | price  | stock | is_active | rating
----+--------+---------------------+-------------+--------+-------+-----------+--------
  1 | KB-001 | Mechanical Keyboard | Electronics |  89.99 |    25 | t         |    4.6
  2 | MS-002 | Wireless Mouse      | Electronics |  24.50 |   120 | t         |    4.3
  3 | MN-003 | 27-inch Monitor     | Electronics | 279.00 |     8 | t         |    4.8
(3 rows)
```

```sql
SELECT name, price FROM products WHERE category = 'Furniture';
```

```text
      name       | price
-----------------+--------
 Standing Desk   | 449.00
 Ergonomic Chair | 329.00
 Desk Lamp       |  45.00
(3 rows)
```

🍃 **MongoDB:** `db.products.find({ category: "Furniture" }, { name: 1, price: 1, _id: 0 })`.
In SQL the **projection** (which columns) comes first, in `SELECT`, and the **filter** comes
later, in `WHERE`.

### `SELECT *` vs naming columns

```text
┌───────────────────┬──────────────────────────┬─────────────────────┐
│                   │ SELECT *                 │ SELECT name, price  │
╞═══════════════════╪══════════════════════════╪═════════════════════╡
│ Good for          │ Exploring data in psql   │ Application code    │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Data transferred  │ Every column, including  │ Only what you need  │
│                   │ large text/JSON          │                     │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Breaks when       │ A column is              │ A named column is   │
│                   │ added/removed and code   │ removed (a clear    │
│                   │ depends on position      │ error)              │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Can use covering  │ Rarely                   │ Yes                 │
│ indexes (ch 08)   │                          │                     │
└───────────────────┴──────────────────────────┴─────────────────────┘
```

**Rule:** `SELECT *` is fine at the psql prompt. In application code, list the columns.

### Computed columns (expressions)

`SELECT` can return calculated values, not just stored columns:

```sql
SELECT name,
       price,
       price * 0.9              AS sale_price,
       round(price * 1.18, 2)   AS price_with_gst
FROM products
WHERE category = 'Furniture';
```

```text
      name       | price  | sale_price | price_with_gst
-----------------+--------+------------+----------------
 Standing Desk   | 449.00 |    404.100 |         529.82
 Ergonomic Chair | 329.00 |    296.100 |         388.22
 Desk Lamp       |  45.00 |     40.500 |          53.10
(3 rows)
```

Nothing is stored; the values are computed for this result only. Notice `price * 0.9` has three
decimals: multiplying two `numeric` values adds their decimal places. Use `round(x, 2)` when you
want money-shaped output.

### SELECT without a table

`SELECT` can evaluate expressions without `FROM`, which makes psql a handy calculator and a
place to test functions:

```sql
SELECT 'Asha' || ' ' || 'Rao' AS full_name, upper('sql') AS shout, length('PostgreSQL') AS len;
```

```text
 full_name | shout | len
-----------+-------+-----
 Asha Rao  | SQL   |  10
(1 row)
```

---

## 2.3 Aliases

🟢 **Essential**

An **alias** is a temporary name for a column or table, valid only within one query.

### Column aliases

```sql
SELECT full_name AS "Customer Name", country AS c FROM customers LIMIT 2;
```

```text
 Customer Name |   c
---------------+-------
 Asha Rao      | India
 Ben Carter    | USA
(2 rows)
```

- `AS` is optional (`country c` also works), but writing `AS` is clearer.
- Use **double quotes** for an alias with spaces or capitals. This is also how you return
  `camelCase` keys to JavaScript: `created_at AS "createdAt"`. Without quotes, `AS createdAt`
  would come back as `createdat` (section 1.13).

### Table aliases

```sql
SELECT p.name, p.price
FROM products AS p
WHERE p.stock = 0;
```

```text
     name      | price
---------------+--------
 Standing Desk | 449.00
 HD Webcam     |  59.00
(2 rows)
```

Table aliases are short names (`p`, `o`, `c`) that save typing. They become **essential** with
joins (chapter 6), where two tables may both have a column called `id`.

### Where you can and cannot use a column alias

```sql
SELECT name, price * stock AS inventory_value
FROM products
WHERE price * stock > 2000          -- repeat the expression here
ORDER BY inventory_value DESC;      -- the alias works here
```

```text
        name         | inventory_value
---------------------+-----------------
 USB-C Cable         |         4995.00
 Wireless Mouse      |         2940.00
 Notebook Set        |         2400.00
 Laptop Stand        |         2399.40
 Mechanical Keyboard |         2249.75
 27-inch Monitor     |         2232.00
(6 rows)
```

Using the alias in `WHERE` fails:

```sql
SELECT name, price * stock AS inventory_value FROM products WHERE inventory_value > 2000;
```

```text
ERROR:  column "inventory_value" does not exist
LINE 1: ...ce * stock AS inventory_value FROM products WHERE inventory_...
                                                             ^
```

**Why?** `WHERE` is evaluated **before** `SELECT` computes its aliases (section 2.14 explains
the full order).

```text
┌──────────┬───────────────────────────────────────────────────┐
│ Clause   │ Can use a SELECT alias?                           │
╞══════════╪═══════════════════════════════════════════════════╡
│ WHERE    │ No (repeat the expression, or use a subquery/CTE) │
├──────────┼───────────────────────────────────────────────────┤
│ GROUP BY │ Yes (PostgreSQL extension)                        │
├──────────┼───────────────────────────────────────────────────┤
│ HAVING   │ No (repeat the aggregate)                         │
├──────────┼───────────────────────────────────────────────────┤
│ ORDER BY │ Yes                                               │
└──────────┴───────────────────────────────────────────────────┘
```

---

## 2.4 Filtering rows with WHERE

🟢 **Essential**

`WHERE` keeps only the rows for which the condition is **true**. Rows where it is false **or
NULL** (unknown) are dropped. Remember that second part; section 2.6 explains why it matters.

### Comparison

```sql
SELECT name, price FROM products WHERE price < 30;
```

```text
      name      | price
----------------+-------
 Wireless Mouse | 24.50
 USB-C Cable    |  9.99
 Notebook Set   | 12.00
(3 rows)
```

### Combining conditions: AND, OR, NOT

```sql
SELECT name, category, price
FROM products
WHERE category = 'Electronics' AND price < 100;
```

```text
        name         |  category   | price
---------------------+-------------+-------
 Mechanical Keyboard | Electronics | 89.99
 Wireless Mouse      | Electronics | 24.50
 HD Webcam           | Electronics | 59.00
(3 rows)
```

```sql
SELECT name, category, stock
FROM products
WHERE category = 'Furniture' OR stock = 0;
```

```text
      name       |  category   | stock
-----------------+-------------+-------
 Standing Desk   | Furniture   |     0
 Ergonomic Chair | Furniture   |     5
 HD Webcam       | Electronics |     0
 Desk Lamp       | Furniture   |    30
(4 rows)
```

### ⚠️ AND binds tighter than OR

"Electronics or Furniture products over 300":

```sql
-- WRONG: AND is evaluated first
SELECT name, category, price
FROM products
WHERE category = 'Electronics' OR category = 'Furniture' AND price > 300;
```

```text
        name         |  category   | price
---------------------+-------------+--------
 Mechanical Keyboard | Electronics |  89.99
 Wireless Mouse      | Electronics |  24.50
 27-inch Monitor     | Electronics | 279.00
 Standing Desk       | Furniture   | 449.00
 Ergonomic Chair     | Furniture   | 329.00
 HD Webcam           | Electronics |  59.00
(6 rows)
```

PostgreSQL read it as `Electronics OR (Furniture AND price > 300)`, so every Electronics product
came back. Parentheses fix it:

```sql
SELECT name, category, price
FROM products
WHERE (category = 'Electronics' OR category = 'Furniture') AND price > 300;
```

```text
      name       | category  | price
-----------------+-----------+--------
 Standing Desk   | Furniture | 449.00
 Ergonomic Chair | Furniture | 329.00
(2 rows)
```

**Rule:** whenever you mix `AND` and `OR`, add parentheses, even when you think you don't need them.

### Ranges: BETWEEN

```sql
SELECT name, price FROM products WHERE price BETWEEN 40 AND 90 ORDER BY price;
```

```text
        name         | price
---------------------+-------
 Desk Lamp           | 45.00
 HD Webcam           | 59.00
 Mechanical Keyboard | 89.99
(3 rows)
```

`BETWEEN a AND b` is **inclusive on both ends**: `price >= 40 AND price <= 90`.

> ⚠️ **Do not use BETWEEN for timestamps.** `placed_at BETWEEN '2026-11-01' AND '2026-11-30'`
> stops at `2026-11-30 00:00:00` and silently misses everything later on 30 November. Use a
> **half-open range** instead: `>= start AND < next_start` (shown below).

### Lists: IN and NOT IN

```sql
SELECT name, category FROM products WHERE category IN ('Accessories', 'Stationery');
```

```text
     name     |  category
--------------+-------------
 Laptop Stand | Accessories
 USB-C Cable  | Accessories
 Notebook Set | Stationery
(3 rows)
```

`IN (a, b)` is shorthand for `= a OR = b`. 🍃 MongoDB: `{ category: { $in: [...] } }`.
`NOT IN` has a nasty trap with NULL, covered in 2.6.

### Pattern matching: LIKE, ILIKE and regex

```sql
SELECT name FROM products WHERE name LIKE '%desk%';     -- LIKE is case-sensitive
```

```text
 name
------
(0 rows)
```

```sql
SELECT name FROM products WHERE name ILIKE '%desk%';    -- ILIKE ignores case
```

```text
     name
---------------
 Standing Desk
 Desk Lamp
(2 rows)
```

```text
┌────────────┬─────────────────────────────────────┬─────────────────┐
│ Pattern    │ Matches                             │ Example         │
╞════════════╪═════════════════════════════════════╪═════════════════╡
│ %          │ Any sequence of characters          │ 'Desk%' matches │
│            │ (including none)                    │ Desk Lamp       │
├────────────┼─────────────────────────────────────┼─────────────────┤
│ _          │ Exactly one character               │ '__-00_'        │
│            │                                     │ matches KB-001  │
├────────────┼─────────────────────────────────────┼─────────────────┤
│ ILIKE      │ Same as LIKE but case-insensitive   │ name ILIKE      │
│            │ (PostgreSQL extension)              │ '%desk%'        │
├────────────┼─────────────────────────────────────┼─────────────────┤
│ ~          │ Regular expression, case-sensitive  │ email ~         │
│            │                                     │ '^[a-e]'        │
├────────────┼─────────────────────────────────────┼─────────────────┤
│ ~*         │ Regular expression,                 │ name ~* 'desk'  │
│            │ case-insensitive                    │                 │
├────────────┼─────────────────────────────────────┼─────────────────┤
│ NOT LIKE / │ Negations                           │ name NOT LIKE   │
│ !~         │                                     │ 'USB%'          │
└────────────┴─────────────────────────────────────┴─────────────────┘
```

```sql
SELECT email FROM customers WHERE email ~ '^[a-e]';
```

```text
      email
------------------
 asha@example.com
 ben@example.com
 chen@example.com
 dina@example.com
 eli@example.com
(5 rows)
```

> 🏭 **In production:** `LIKE 'abc%'` (prefix) can use a suitable index, but `LIKE '%abc%'` and
> `ILIKE '%abc%'` must scan every row. For search boxes on large tables use the `pg_trgm`
> extension or full-text search (chapter 8). To pass user input to `LIKE`, escape `%` and `_`
> in it first, or a user typing `%` matches everything.

### Dates and times

```sql
-- All orders placed in November 2026 (half-open range)
SELECT id, total, placed_at
FROM orders
WHERE placed_at >= '2026-11-01' AND placed_at < '2026-12-01'
ORDER BY placed_at;
```

```text
 id | total  |       placed_at
----+--------+------------------------
  3 | 449.00 | 2026-11-02 09:05:00+00
  4 |  24.50 | 2026-11-04 14:22:00+00
 10 |  45.00 | 2026-11-18 13:00:00+00
  8 |  57.00 | 2026-11-20 16:45:00+00
  6 | 329.00 | 2026-11-25 20:10:00+00
  9 |   9.99 | 2026-11-27 07:55:00+00
(6 rows)
```

```sql
-- Orders in the last 7 days (relative to now; your result depends on today's date)
SELECT id, placed_at FROM orders WHERE placed_at > now() - interval '7 days';
```

PostgreSQL converts the string `'2026-11-01'` to a `timestamptz` automatically because it is
compared with a `timestamptz` column. It is interpreted in the **session time zone**
(UTC in the Docker image), so `'2026-11-01'` means midnight UTC.

### WHERE in MongoDB terms

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ MongoDB filter                   │ PostgreSQL WHERE                │
╞══════════════════════════════════╪═════════════════════════════════╡
│ { price: 30 }                    │ price = 30                      │
├──────────────────────────────────┼─────────────────────────────────┤
│ { price: { $ne: 30 } }           │ price <> 30 (also !=)           │
├──────────────────────────────────┼─────────────────────────────────┤
│ { price: { $gt: 10, $lte: 50 } } │ price > 10 AND price <= 50      │
├──────────────────────────────────┼─────────────────────────────────┤
│ { category: { $in: ['A', 'B'] }  │ category IN ('A', 'B')          │
│ }                                │                                 │
├──────────────────────────────────┼─────────────────────────────────┤
│ { $or: [ {a: 1}, {b: 2} ] }      │ a = 1 OR b = 2                  │
├──────────────────────────────────┼─────────────────────────────────┤
│ { name: /desk/i }                │ name ILIKE '%desk%' or name ~*  │
│                                  │ 'desk'                          │
├──────────────────────────────────┼─────────────────────────────────┤
│ { city: null }                   │ city IS NULL (see 2.6: not city │
│                                  │ = NULL)                         │
├──────────────────────────────────┼─────────────────────────────────┤
│ { phone: { $exists: true, $ne:   │ phone IS NOT NULL               │
│ null } }                         │                                 │
└──────────────────────────────────┴─────────────────────────────────┘
```

---

## 2.5 Operators and expressions

🟢 **Essential**

An **expression** is anything that produces a value: a column, a literal (`42`, `'text'`), a
function call, or a combination using operators. Expressions can appear in `SELECT`, `WHERE`,
`ORDER BY`, `GROUP BY`, `HAVING`, `UPDATE ... SET` and more.

### Operators reference

```text
┌──────────────┬─────────────────────────┬─────────────────┬─────────┐
│ Category     │ Operators               │ Example         │ Result  │
╞══════════════╪═════════════════════════╪═════════════════╪═════════╡
│ Arithmetic   │ + - * / % ^             │ 2 ^ 10          │ 1024    │
├──────────────┼─────────────────────────┼─────────────────┼─────────┤
│ Comparison   │ = <> != < > <= >=       │ 5 <> 3          │ true    │
├──────────────┼─────────────────────────┼─────────────────┼─────────┤
│ Logical      │ AND OR NOT              │ true AND NOT    │ true    │
│              │                         │ false           │         │
├──────────────┼─────────────────────────┼─────────────────┼─────────┤
│ String       │ ||                      │ 'Pg' || 'SQL'   │ 'PgSQL' │
│ concat       │                         │                 │         │
├──────────────┼─────────────────────────┼─────────────────┼─────────┤
│ Pattern      │ LIKE ILIKE ~ ~*         │ 'Desk' LIKE     │ true    │
│              │                         │ 'D%'            │         │
├──────────────┼─────────────────────────┼─────────────────┼─────────┤
│ Range / list │ BETWEEN, IN             │ 5 BETWEEN 1 AND │ true    │
│              │                         │ 10              │         │
├──────────────┼─────────────────────────┼─────────────────┼─────────┤
│ NULL test    │ IS NULL, IS NOT NULL,   │ NULL IS NULL    │ true    │
│              │ IS DISTINCT FROM        │                 │         │
├──────────────┼─────────────────────────┼─────────────────┼─────────┤
│ Cast         │ ::type, CAST(x AS type) │ '42'::integer   │ 42      │
└──────────────┴─────────────────────────┴─────────────────┴─────────┘
```

### ⚠️ Integer division

```sql
SELECT 2 + 3 AS sum, 10 / 3 AS int_div, 10 / 3.0 AS dec_div, 10 % 3 AS remainder, 2 ^ 10 AS power;
```

```text
 sum | int_div |      dec_div       | remainder | power
-----+---------+--------------------+-----------+-------
   5 |       3 | 3.3333333333333333 |         1 |  1024
(1 row)
```

**Integer divided by integer is an integer** (the fraction is thrown away): `10 / 3 = 3`,
`7 / 2 = 3`. JavaScript would give `3.333...` and `3.5`. This bites when calculating
percentages from counts: `delivered / total * 100` gives `0`. Cast one side:

```sql
SELECT 7 / 2 AS int_div, 7 / 2::numeric AS num_div, 7::numeric / 2 AS num_div2;
```

```text
 int_div |      num_div       |      num_div2
---------+--------------------+--------------------
       3 | 3.5000000000000000 | 3.5000000000000000
(1 row)
```

### Casting: `::` and `CAST`

```sql
SELECT '42'::integer + 1 AS cast_add, CAST('2026-11-28' AS date) AS d;
```

```text
 cast_add |     d
----------+------------
       43 | 2026-11-28
(1 row)
```

`x::type` is PostgreSQL shorthand; `CAST(x AS type)` is the SQL standard. They do the same thing.
An impossible cast is an error, not `NaN`:

```text
ERROR:  invalid input syntax for type numeric: "abc"
```

### Operator precedence (highest first)

```text
┌─────────────┬───────────────────────────────┐
│ Precedence  │ Operators                     │
╞═════════════╪═══════════════════════════════╡
│ 1 (highest) │ :: (cast)                     │
├─────────────┼───────────────────────────────┤
│ 2           │ unary minus                   │
├─────────────┼───────────────────────────────┤
│ 3           │ ^                             │
├─────────────┼───────────────────────────────┤
│ 4           │ * / %                         │
├─────────────┼───────────────────────────────┤
│ 5           │ + -                           │
├─────────────┼───────────────────────────────┤
│ 6           │ other operators, including || │
├─────────────┼───────────────────────────────┤
│ 7           │ BETWEEN, IN, LIKE, ILIKE      │
├─────────────┼───────────────────────────────┤
│ 8           │ < > = <= >= <>                │
├─────────────┼───────────────────────────────┤
│ 9           │ IS NULL, IS NOT NULL          │
├─────────────┼───────────────────────────────┤
│ 10          │ NOT                           │
├─────────────┼───────────────────────────────┤
│ 11          │ AND                           │
├─────────────┼───────────────────────────────┤
│ 12 (lowest) │ OR                            │
└─────────────┴───────────────────────────────┘
```

`1 + 2 * 3` is `7`; `(1 + 2) * 3` is `9`. When in doubt, use parentheses.

### Everyday functions

**Text:**

```sql
SELECT lower('Asha@Example.COM')               AS l,
       trim('  hi  ')                          AS t,
       substring('PostgreSQL' from 1 for 8)    AS s,
       replace('a-b-c', '-', '/')              AS r,
       split_part('asha@example.com', '@', 2)  AS domain,
       left('Keyboard', 3)                     AS lft;
```

```text
        l         | t  |    s     |   r   |   domain    | lft
------------------+----+----------+-------+-------------+-----
 asha@example.com | hi | PostgreS | a/b/c | example.com | Key
(1 row)
```

**Numbers:**

```sql
SELECT abs(-5) AS abs, ceil(4.1) AS ceil, floor(4.9) AS floor,
       round(4.567, 1) AS round, trunc(4.567, 1) AS trunc,
       greatest(3, 9, 4) AS greatest, least(3, 9, 4) AS least;
```

```text
 abs | ceil | floor | round | trunc | greatest | least
-----+------+-------+-------+-------+----------+-------
   5 |    5 |     4 |   4.6 |   4.5 |        9 |     3
(1 row)
```

**Dates and times** (your values will differ; this ran on 2026-11-28):

```sql
SELECT current_date                              AS today,
       '2026-12-25'::date - current_date         AS days_to_christmas,
       extract(year from now())                  AS yr,
       date_trunc('day', now())                  AS start_of_day;
```

```text
   today    | days_to_christmas |  yr  |      start_of_day
------------+-------------------+------+------------------------
 2026-11-28 |                27 | 2026 | 2026-11-28 00:00:00+00
(1 row)
```

```text
┌─────────────────────────┬─────────────┬────────────────────────────┐
│ Function / expression   │ Returns     │ Note                       │
╞═════════════════════════╪═════════════╪════════════════════════════╡
│ now()                   │ timestamptz │ Start time of the current  │
│                         │             │ transaction (same value    │
│                         │             │ for every row)             │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ current_date            │ date        │ Today, in the session time │
│                         │             │ zone                       │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ now() + interval '30    │ timestamptz │ Interval arithmetic: '2    │
│ minutes'                │             │ days', '1 month', '1 year' │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ date - date             │ integer     │ Number of days             │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ date_trunc('month', ts) │ timestamptz │ Start of the month; great  │
│                         │             │ for grouping (2.11)        │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ extract(dow from ts)    │ numeric     │ Parts: year, month, day,   │
│                         │             │ hour, dow (0 = Sunday),    │
│                         │             │ epoch                      │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ to_char(ts,             │ text        │ Formatting for display     │
│ 'YYYY-MM-DD')           │             │                            │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ age(ts)                 │ interval    │ Time since ts, e.g. '1     │
│                         │             │ year 2 mons 3 days'        │
└─────────────────────────┴─────────────┴────────────────────────────┘
```

---

## 2.6 NULL handling

🟢 **Essential** — this is the most common source of subtle SQL bugs.

### What NULL means

`NULL` means **"unknown" or "missing"**. It is not zero, not an empty string, and not `false`.
Chen's `city` is NULL: we don't know it. That is different from `''` (we know it is empty).

🍃 **MongoDB:** a missing field and `null` are both "no value". In PostgreSQL every row has every
column, so "missing" is always represented as `NULL`.

### Three-valued logic

Because NULL is "unknown", **any comparison with NULL is also unknown (NULL)**, not true or false:

```sql
SELECT NULL = NULL AS eq, NULL IS NULL AS is_null, 1 + NULL AS plus, 'a' || NULL AS concat;
```

```text
   eq   | is_null |  plus  | concat
--------+---------+--------+--------
 (null) | t       | (null) | (null)
(1 row)
```

"Is one unknown value equal to another unknown value?" — unknown. And most operators return
NULL if any input is NULL (`1 + NULL`, `'a' || NULL`).

```sql
SELECT NULL AND false AS a, NULL AND true AS b, NULL OR true AS c, NULL OR false AS d, NOT NULL AS e;
```

```text
 a |   b    | c |   d    |   e
---+--------+---+--------+--------
 f | (null) | t | (null) | (null)
(1 row)
```

```text
┌───────┬──────┬─────────┬────────┐
│ A     │ B    │ A AND B │ A OR B │
╞═══════╪══════╪═════════╪════════╡
│ true  │ NULL │ NULL    │ true   │
├───────┼──────┼─────────┼────────┤
│ false │ NULL │ false   │ NULL   │
├───────┼──────┼─────────┼────────┤
│ NULL  │ NULL │ NULL    │ NULL   │
└───────┴──────┴─────────┴────────┘
```

`false AND anything` is false, and `true OR anything` is true, even if "anything" is unknown.

### Testing for NULL: IS NULL, never = NULL

```sql
SELECT full_name, city FROM customers WHERE city = NULL;     -- always returns nothing
```

```text
 full_name | city
-----------+------
(0 rows)
```

```sql
SELECT full_name, city FROM customers WHERE city IS NULL;
```

```text
 full_name |  city
-----------+--------
 Chen Li   | (null)
(1 row)
```

```sql
SELECT full_name, phone FROM customers WHERE phone IS NOT NULL;
```

```text
  full_name  |      phone
-------------+------------------
 Asha Rao    | +91-98450-00001
 Dina Shah   | +91-98200-00004
 Fatima Khan | +971-50-000-0006
(3 rows)
```

### ⚠️ WHERE silently drops NULL rows

"Products rated below 4":

```sql
SELECT name, rating FROM products WHERE rating < 4;
```

```text
    name     | rating
-------------+--------
 USB-C Cable |    3.9
 HD Webcam   |    3.2
(2 rows)
```

The two **unrated** products are neither "below 4" nor "not below 4"; they are unknown, so they
are dropped. Even `WHERE NOT (rating >= 4)` returns the same two rows, because `NOT NULL` is
still NULL. If unrated products should be included, say so explicitly:

```sql
SELECT name, rating FROM products WHERE rating < 4 OR rating IS NULL;
```

```text
      name       | rating
-----------------+--------
 Ergonomic Chair | (null)
 USB-C Cable     |    3.9
 HD Webcam       |    3.2
 Notebook Set    | (null)
(4 rows)
```

### ⚠️ The NOT IN trap

```sql
SELECT count(*) FROM customers WHERE city NOT IN ('Austin');
```

```text
 count
-------
     4
(1 row)
```

Six customers, one in Austin… but the answer is 4, not 5. Chen (city NULL) is excluded because
`NULL NOT IN ('Austin')` is unknown. Worse, if the list itself contains a NULL, **nothing** matches:

```sql
SELECT count(*) FROM customers WHERE city NOT IN ('Austin', NULL);
```

```text
 count
-------
     0
(1 row)
```

`x NOT IN (a, NULL)` means `x <> a AND x <> NULL`, and `x <> NULL` is always unknown. This happens
in real code when the list comes from a subquery that returns a NULL. Chapter 6 shows the safe
alternative, `NOT EXISTS`.

### COALESCE: replace NULL with a default

`coalesce(a, b, c, ...)` returns the first argument that is not NULL:

```sql
SELECT full_name,
       coalesce(city, 'Unknown')   AS city,
       coalesce(phone, 'no phone') AS phone
FROM customers;
```

```text
  full_name  |   city    |      phone
-------------+-----------+------------------
 Asha Rao    | Bengaluru | +91-98450-00001
 Ben Carter  | Austin    | no phone
 Chen Li     | Unknown   | no phone
 Dina Shah   | Mumbai    | +91-98200-00004
 Eli Novak   | Berlin    | no phone
 Fatima Khan | Dubai     | +971-50-000-0006
(6 rows)
```

All arguments must be of compatible types. `coalesce(rating, 'Not rated')` fails because `rating`
is numeric; convert first: `coalesce(rating::text, 'Not rated')`.

🍃 MongoDB's `$ifNull`; JavaScript's `??`.

### NULLIF: turn a value into NULL

`nullif(a, b)` returns NULL if `a = b`, otherwise `a`. Its classic use is avoiding division by zero:

```sql
SELECT nullif(0, 0) AS a, nullif(5, 0) AS b, 100 / nullif(0, 0) AS safe_div;
```

```text
   a    | b | safe_div
--------+---+----------
 (null) | 5 |   (null)
(1 row)
```

`100 / 0` is an error (`division by zero`); `100 / NULL` is simply NULL. Another use:
`nullif(trim(input), '')` turns empty strings into NULL.

### IS DISTINCT FROM: NULL-safe comparison

```sql
SELECT 1 IS DISTINCT FROM NULL     AS a,
       NULL IS DISTINCT FROM NULL  AS b,
       NULL IS NOT DISTINCT FROM NULL AS c;
```

```text
 a | b | c
---+---+---
 t | f | t
(1 row)
```

`IS DISTINCT FROM` works like `<>` but treats NULL as a normal comparable value. Useful for "did
this value change?" checks: `WHERE new.email IS DISTINCT FROM old.email` (chapter 11, triggers).

### NULL behaviour summary

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Situation               │ Behaviour                                │
╞═════════════════════════╪══════════════════════════════════════════╡
│ x = NULL, x <> NULL     │ Always NULL (unknown). Use IS NULL / IS  │
│                         │ NOT NULL                                 │
├─────────────────────────┼──────────────────────────────────────────┤
│ WHERE condition is NULL │ Row is dropped (same as false)           │
├─────────────────────────┼──────────────────────────────────────────┤
│ Arithmetic / concat     │ Result is NULL. Use coalesce. (concat()  │
│ with NULL               │ function ignores NULLs)                  │
├─────────────────────────┼──────────────────────────────────────────┤
│ Aggregates (sum, avg,   │ Ignore NULLs (2.10)                      │
│ count(col))             │                                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ count(*)                │ Counts rows, including those with NULLs  │
├─────────────────────────┼──────────────────────────────────────────┤
│ ORDER BY                │ NULLs sort as larger than any value:     │
│                         │ last in ASC, first in DESC (2.7)         │
├─────────────────────────┼──────────────────────────────────────────┤
│ UNIQUE constraint       │ Multiple NULLs allowed by default (NULL  │
│                         │ is not equal to NULL)                    │
├─────────────────────────┼──────────────────────────────────────────┤
│ GROUP BY, DISTINCT      │ All NULLs are grouped together as one    │
│                         │ value                                    │
├─────────────────────────┼──────────────────────────────────────────┤
│ NOT IN list containing  │ Never true; returns no rows              │
│ NULL                    │                                          │
├─────────────────────────┼──────────────────────────────────────────┤
│ JavaScript (pg driver)  │ NULL arrives as null                     │
└─────────────────────────┴──────────────────────────────────────────┘
```

---

## 2.7 Sorting with ORDER BY

🟢 **Essential**

```sql
ORDER BY expression [ ASC | DESC ] [ NULLS { FIRST | LAST } ] [, ...]
```

`ASC` (ascending, smallest first) is the default.

```sql
SELECT name, price FROM products ORDER BY price DESC LIMIT 4;
```

```text
        name         | price
---------------------+--------
 Standing Desk       | 449.00
 Ergonomic Chair     | 329.00
 27-inch Monitor     | 279.00
 Mechanical Keyboard |  89.99
(4 rows)
```

### Multiple sort keys

Rows are sorted by the first key; the second key only breaks ties within the first:

```sql
SELECT name, category, price FROM products ORDER BY category, price DESC;
```

```text
        name         |  category   | price
---------------------+-------------+--------
 Laptop Stand        | Accessories |  39.99
 USB-C Cable         | Accessories |   9.99
 27-inch Monitor     | Electronics | 279.00
 Mechanical Keyboard | Electronics |  89.99
 HD Webcam           | Electronics |  59.00
 Wireless Mouse      | Electronics |  24.50
 Standing Desk       | Furniture   | 449.00
 Ergonomic Chair     | Furniture   | 329.00
 Desk Lamp           | Furniture   |  45.00
 Notebook Set        | Stationery  |  12.00
(10 rows)
```

Each key has its own direction: here `category` is ascending and `price` descending.
🍃 MongoDB: `.sort({ category: 1, price: -1 })`.

### NULLS FIRST / NULLS LAST

PostgreSQL treats NULL as **larger than every value**. So in `DESC` order NULLs come **first**,
which is rarely what you want for "top rated":

```sql
SELECT name, rating FROM products ORDER BY rating DESC;
```

```text
        name         | rating
---------------------+--------
 Notebook Set        | (null)
 Ergonomic Chair     | (null)
 27-inch Monitor     |    4.8
 Mechanical Keyboard |    4.6
 ...
```

```sql
SELECT name, rating FROM products ORDER BY rating DESC NULLS LAST;
```

```text
        name         | rating
---------------------+--------
 27-inch Monitor     |    4.8
 Mechanical Keyboard |    4.6
 Standing Desk       |    4.5
 Desk Lamp           |    4.4
 Wireless Mouse      |    4.3
 Laptop Stand        |    4.1
 USB-C Cable         |    3.9
 HD Webcam           |    3.2
 Ergonomic Chair     | (null)
 Notebook Set        | (null)
(10 rows)
```

🍃 MongoDB sorts null/missing **first** in ascending order; PostgreSQL sorts them **last** in
ascending order. Be explicit if your API must match old MongoDB behaviour.

### Sorting by expressions

```sql
SELECT full_name, length(full_name) FROM customers ORDER BY length(full_name) DESC, full_name;
```

```text
  full_name  | length
-------------+--------
 Fatima Khan |     11
 Ben Carter  |     10
 Dina Shah   |      9
 Eli Novak   |      9
 Asha Rao    |      8
 Chen Li     |      7
(6 rows)
```

You may also sort by column position (`ORDER BY 2 DESC`), but this breaks silently when someone
reorders the `SELECT` list. Avoid it in application code.

### Deterministic ordering: always add a tie-breaker

If two rows have the same sort value, their relative order is **not guaranteed**, and can differ
between two runs of the same query. Dina and Eli above both have length 9; `full_name` breaks the
tie. For anything that is paginated, end the `ORDER BY` with a **unique** column (usually `id`):

```sql
ORDER BY placed_at DESC, id DESC
```

### Sorting text

Text sorts according to the database's **collation** (language rules). With the default
`en_US.utf8` collation, sorting is case-insensitive-looking and ignores some punctuation, which
can differ from JavaScript's `Array.prototype.sort()`. If exact byte order matters (for example
for codes), use `ORDER BY sku COLLATE "C"`.

---

## 2.8 LIMIT, OFFSET and pagination

🟢 **Essential**

```sql
LIMIT row_count            -- return at most this many rows
OFFSET skip_count          -- skip this many rows first
```

```sql
SELECT id, name FROM products ORDER BY id LIMIT 3 OFFSET 3;   -- "page 2" of size 3
```

```text
 id |      name
----+-----------------
  4 | Standing Desk
  5 | Ergonomic Chair
  6 | Laptop Stand
(3 rows)
```

The SQL-standard spelling `FETCH FIRST 3 ROWS ONLY` does the same as `LIMIT 3`.
🍃 MongoDB: `.skip(3).limit(3)`.

**`LIMIT` without `ORDER BY` returns an arbitrary set of rows.** Always combine them.

### Offset pagination

For page `p` (starting at 1) with `size` rows per page:

```sql
-- page = 3, size = 20  ->  OFFSET (3 - 1) * 20 = 40
SELECT id, name, price
FROM products
ORDER BY name, id
LIMIT 20 OFFSET 40;
```

Simple, and it supports "jump to page 7". But it has two problems on large tables:

1. **It gets slower with every page.** `OFFSET 100000` still makes PostgreSQL produce and throw
   away 100,000 rows.
2. **Rows shift between requests.** If a new row is inserted while a user reads page 1, page 2
   shows the last row of page 1 again (or skips one when rows are deleted).

### Keyset (cursor) pagination

Instead of "skip N rows", say "give me the rows **after the last one I saw**":

```sql
-- First page: newest orders
SELECT id, placed_at, total
FROM orders
ORDER BY placed_at DESC, id DESC
LIMIT 3;
```

```text
 id |       placed_at        | total
----+------------------------+--------
  9 | 2026-11-27 07:55:00+00 |   9.99
  6 | 2026-11-25 20:10:00+00 | 329.00
  8 | 2026-11-20 16:45:00+00 |  57.00
(3 rows)
```

The API returns the last row's `(placed_at, id)` as the cursor. The next page:

```sql
SELECT id, placed_at, total
FROM orders
WHERE (placed_at, id) < ('2026-11-20 16:45+00', 8)    -- after the cursor
ORDER BY placed_at DESC, id DESC
LIMIT 3;
```

```text
 id |       placed_at        | total
----+------------------------+--------
 10 | 2026-11-18 13:00:00+00 |  45.00
  4 | 2026-11-04 14:22:00+00 |  24.50
  3 | 2026-11-02 09:05:00+00 | 449.00
(3 rows)
```

`(placed_at, id) < (x, y)` is a **row comparison**: it means `placed_at < x OR (placed_at = x AND
id < y)`. The `id` tie-breaker guarantees no row is skipped or repeated when two orders share a
timestamp.

```text
┌───────────────┬─────────────────────┬──────────────────────────────┐
│               │ Offset pagination   │ Keyset (cursor) pagination   │
╞═══════════════╪═════════════════════╪══════════════════════════════╡
│ Request       │ ?page=3&size=20     │ ?after=<cursor>&size=20      │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Speed on deep │ Slower each page    │ Constant, with an index on   │
│ pages         │                     │ the sort columns             │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Stable when   │ No (duplicates /    │ Yes                          │
│ data changes  │ skips)              │                              │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Jump to page  │ Yes                 │ No (next / previous only)    │
│ N             │                     │                              │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Total page    │ Easy (needs a       │ Not natural                  │
│ count         │ count(*))           │                              │
├───────────────┼─────────────────────┼──────────────────────────────┤
│ Best for      │ Admin tables, small │ Feeds, infinite scroll,      │
│               │ data sets           │ APIs, large tables           │
└───────────────┴─────────────────────┴──────────────────────────────┘
```

> 🏭 **In production:** keyset pagination needs an index matching the `ORDER BY`, here
> `(placed_at DESC, id DESC)` (chapter 8). Encode the cursor (for example base64 JSON) so clients
> treat it as opaque.

---

## 2.9 DISTINCT and DISTINCT ON

🟢 **Essential** (DISTINCT) · 🟡 **Important** (DISTINCT ON)

### DISTINCT: remove duplicate rows

```sql
SELECT DISTINCT category FROM products ORDER BY category;
```

```text
  category
-------------
 Accessories
 Electronics
 Furniture
 Stationery
(4 rows)
```

`DISTINCT` applies to the **whole row** of selected columns, not to the first column only:

```sql
SELECT DISTINCT country, city FROM customers WHERE country = 'India';
```

```text
 country |   city
---------+-----------
 India   | Bengaluru
 India   | Mumbai
(2 rows)
```

Counting distinct values:

```sql
SELECT count(DISTINCT country) AS countries FROM customers;    -- 5
```

🍃 MongoDB: `db.products.distinct("category")`.

> ⚠️ **Using DISTINCT to hide duplicates from a bad join** is a common smell. If a query returns
> duplicates you did not expect, fix the join (chapter 6) instead of adding `DISTINCT`, which
> also costs a sort or hash of the whole result.

### DISTINCT ON: the first row of each group (PostgreSQL only)

"For each customer, their **most recent** order":

```sql
SELECT DISTINCT ON (customer_id)
       customer_id, id AS order_id, placed_at, total
FROM orders
ORDER BY customer_id, placed_at DESC;
```

```text
 customer_id | order_id |       placed_at        | total
-------------+----------+------------------------+--------
           1 |       10 | 2026-11-18 13:00:00+00 |  45.00
           2 |        4 | 2026-11-04 14:22:00+00 |  24.50
           3 |        5 | 2026-10-20 08:00:00+00 |  49.98
           4 |        6 | 2026-11-25 20:10:00+00 | 329.00
           5 |        9 | 2026-11-27 07:55:00+00 |   9.99
(5 rows)
```

How it works: rows are sorted by `ORDER BY`, then for each distinct value of `customer_id` only
the **first** row is kept. The `ORDER BY` must **start with** the `DISTINCT ON` columns; the
remaining sort keys decide which row is "first".

"Most expensive product in each category":

```sql
SELECT DISTINCT ON (category) category, name, price
FROM products
ORDER BY category, price DESC;
```

```text
  category   |      name       | price
-------------+-----------------+--------
 Accessories | Laptop Stand    |  39.99
 Electronics | 27-inch Monitor | 279.00
 Furniture   | Standing Desk   | 449.00
 Stationery  | Notebook Set    |  12.00
(4 rows)
```

This "latest/top row per group" question is extremely common (latest status per shipment, last
message per conversation). `DISTINCT ON` is the shortest answer; window functions (chapter 7)
are the portable, more flexible one.

---

# Part B — Summarizing data

## 2.10 Aggregate functions

🟢 **Essential**

An **aggregate function** takes many rows and returns **one** value.

```sql
SELECT count(*)                  AS total_products,
       count(rating)             AS rated_products,
       count(DISTINCT category)  AS categories
FROM products;
```

```text
 total_products | rated_products | categories
----------------+----------------+------------
             10 |              8 |          4
(1 row)
```

```sql
SELECT sum(total)             AS revenue,
       avg(total)             AS avg_order,
       round(avg(total), 2)   AS avg_rounded,
       min(total)             AS smallest,
       max(total)             AS largest
FROM orders
WHERE status <> 'cancelled';
```

```text
 revenue |      avg_order       | avg_rounded | smallest | largest
---------+----------------------+-------------+----------+---------
 1423.45 | 158.1611111111111111 |      158.16 |     9.99 |  449.00
(1 row)
```

### The common aggregates

```text
┌──────────────────┬───────────────┬──────────────┬──────────────────┐
│ Function         │ Returns       │ NULL         │ Note             │
│                  │               │ handling     │                  │
╞══════════════════╪═══════════════╪══════════════╪══════════════════╡
│ count(*)         │ Number of     │ Counts every │ The usual "how   │
│                  │ rows          │ row          │ many"            │
├──────────────────┼───────────────┼──────────────┼──────────────────┤
│ count(col)       │ Rows where    │ Skips NULLs  │ count(rating) =  │
│                  │ col is not    │              │ 8, not 10        │
│                  │ NULL          │              │                  │
├──────────────────┼───────────────┼──────────────┼──────────────────┤
│ count(DISTINCT   │ Number of     │ Skips NULLs  │                  │
│ col)             │ distinct      │              │                  │
│                  │ non-NULL      │              │                  │
│                  │ values        │              │                  │
├──────────────────┼───────────────┼──────────────┼──────────────────┤
│ sum(col)         │ Total         │ Skips NULLs; │ Wrap in          │
│                  │               │ NULL if no   │ coalesce(..., 0) │
│                  │               │ rows         │                  │
├──────────────────┼───────────────┼──────────────┼──────────────────┤
│ avg(col)         │ Mean          │ Skips NULLs  │ Returns numeric  │
│                  │               │              │ for integer      │
│                  │               │              │ input            │
├──────────────────┼───────────────┼──────────────┼──────────────────┤
│ min(col) /       │ Smallest /    │ Skips NULLs  │ Works on         │
│ max(col)         │ largest       │              │ numbers, text,   │
│                  │               │              │ dates            │
├──────────────────┼───────────────┼──────────────┼──────────────────┤
│ string_agg(col,  │ Text joined   │ Skips NULLs  │ Supports ORDER   │
│ sep)             │ with sep      │              │ BY inside        │
├──────────────────┼───────────────┼──────────────┼──────────────────┤
│ array_agg(col)   │ An array of   │ Includes     │ Supports ORDER   │
│                  │ values        │ NULLs        │ BY inside        │
├──────────────────┼───────────────┼──────────────┼──────────────────┤
│ bool_and /       │ true if all / │ Skips NULLs  │                  │
│ bool_or          │ any are true  │              │                  │
└──────────────────┴───────────────┴──────────────┴──────────────────┘
```

🍃 MongoDB: `$group` with `$sum: 1`, `$sum`, `$avg`, `$min`, `$max`, `$push`, `$addToSet`.

### Aggregates ignore NULLs, which changes averages

```sql
SELECT avg(rating) AS avg_ignoring_nulls, avg(coalesce(rating, 0)) AS avg_nulls_as_zero
FROM products;
```

```text
 avg_ignoring_nulls | avg_nulls_as_zero
--------------------+--------------------
 4.2250000000000000 | 3.3800000000000000
(1 row)
```

The first is the average of the 8 rated products. The second treats unrated as 0 over 10
products. Usually the first is what you want, but decide consciously.

### sum() of no rows is NULL, not 0

```sql
SELECT sum(total) FROM orders WHERE status = 'refunded';               -- (null)
SELECT coalesce(sum(total), 0) AS refunded FROM orders WHERE status = 'refunded';   -- 0
```

`count()` of no rows is `0`, but `sum`, `avg`, `min` and `max` of no rows are NULL. Your
TypeScript code then receives `null` where it expected a number. Wrap with `coalesce(..., 0)`.

### Collecting values: string_agg and array_agg

```sql
SELECT string_agg(name, ', ' ORDER BY name) AS furniture FROM products WHERE category = 'Furniture';
```

```text
                 furniture
-------------------------------------------
 Desk Lamp, Ergonomic Chair, Standing Desk
(1 row)
```

```sql
SELECT array_agg(sku ORDER BY sku) AS out_of_stock FROM products WHERE stock = 0;
```

```text
  out_of_stock
-----------------
 {DK-004,WC-008}
(1 row)
```

The `pg` driver turns `{DK-004,WC-008}` into a JavaScript array `['DK-004', 'WC-008']`.

```sql
SELECT bool_and(is_active) AS all_active, bool_or(stock = 0) AS any_out_of_stock FROM products;
```

```text
 all_active | any_out_of_stock
------------+------------------
 f          | t
(1 row)
```

### FILTER: several conditional aggregates in one pass

`FILTER (WHERE ...)` restricts which rows a single aggregate sees. It replaces several separate
queries with one:

```sql
SELECT count(*)                                         AS all_orders,
       count(*)   FILTER (WHERE status = 'delivered')   AS delivered,
       count(*)   FILTER (WHERE coupon_code IS NOT NULL) AS with_coupon,
       sum(total) FILTER (WHERE status <> 'cancelled')  AS revenue
FROM orders;
```

```text
 all_orders | delivered | with_coupon | revenue
------------+-----------+-------------+---------
         10 |         4 |           3 | 1423.45
(1 row)
```

This is perfect for dashboard counters ("12 pending, 40 shipped, 3 cancelled").

### ⚠️ Mixing aggregates and plain columns

"Which product is the most expensive?" A first attempt:

```sql
SELECT name, max(price) FROM products;
```

```text
ERROR:  column "products.name" must appear in the GROUP BY clause or be used in an aggregate function
LINE 1: SELECT name, max(price) FROM products;
               ^
```

`max(price)` collapses 10 rows into one, but `name` has 10 different values; PostgreSQL refuses
to guess which one you mean. (MySQL in some modes silently picks a random one.) The correct way to
get "the row with the maximum" is to sort and limit:

```sql
SELECT name, price FROM products ORDER BY price DESC LIMIT 1;
```

---

## 2.11 GROUP BY

🟢 **Essential**

`GROUP BY` splits rows into **groups** with equal values, then runs aggregates **per group**,
returning one row per group.

```mermaid
flowchart LR
    subgraph Rows["products (10 rows)"]
        r1["Electronics 89.99"]
        r2["Electronics 24.50"]
        r3["Furniture 449.00"]
        r4["Furniture 329.00"]
        r5["Accessories 39.99"]
        r6["..."]
    end
    subgraph Groups["GROUP BY category"]
        g1["Electronics: 4 rows"]
        g2["Furniture: 3 rows"]
        g3["Accessories: 2 rows"]
        g4["Stationery: 1 row"]
    end
    subgraph Out["One result row per group"]
        o1["Electronics | 4 | 113.12"]
        o2["Furniture | 3 | 274.33"]
        o3["Accessories | 2 | 24.99"]
        o4["Stationery | 1 | 12.00"]
    end
    Rows --> Groups --> Out
```

```sql
SELECT category,
       count(*)              AS products,
       round(avg(price), 2)  AS avg_price,
       sum(stock)            AS units_in_stock
FROM products
GROUP BY category
ORDER BY products DESC, category;
```

```text
  category   | products | avg_price | units_in_stock
-------------+----------+-----------+----------------
 Electronics |        4 |    113.12 |            153
 Furniture   |        3 |    274.33 |             35
 Accessories |        2 |     24.99 |            560
 Stationery  |        1 |     12.00 |            200
(4 rows)
```

🍃 MongoDB:

```js
db.products.aggregate([
  { $group: { _id: "$category", products: { $sum: 1 },
              avg_price: { $avg: "$price" }, units_in_stock: { $sum: "$stock" } } },
  { $sort: { products: -1, _id: 1 } }
]);
```

### The golden rule of GROUP BY

> Every column in `SELECT` must either be **in the `GROUP BY`** or be **inside an aggregate**.

```sql
SELECT category, name, count(*) FROM products GROUP BY category;
```

```text
ERROR:  column "products.name" must appear in the GROUP BY clause or be used in an aggregate function
```

A category group has several names; which one should appear? Either group by `name` too, or
aggregate it (`string_agg(name, ', ')`, `min(name)`). (Exception: if you group by a table's primary
key, you may select any other column of that table, because there is only one value per key. You
will use this with joins in chapter 6.)

### More examples

Revenue by order status:

```sql
SELECT status, count(*) AS orders, sum(total) AS amount
FROM orders
GROUP BY status
ORDER BY amount DESC;
```

```text
  status   | orders | amount
-----------+--------+--------
 shipped   |      3 | 551.00
 delivered |      4 | 533.46
 pending   |      2 | 338.99
 cancelled |      1 |  24.50
(4 rows)
```

Customer lifetime value (`WHERE` filters rows **before** grouping):

```sql
SELECT customer_id, count(*) AS orders, sum(total) AS lifetime_value
FROM orders
WHERE status <> 'cancelled'
GROUP BY customer_id
ORDER BY lifetime_value DESC;
```

```text
 customer_id | orders | lifetime_value
-------------+--------+----------------
           4 |      3 |         475.99
           2 |      1 |         449.00
           1 |      3 |         438.49
           3 |      1 |          49.98
           5 |      1 |           9.99
(5 rows)
```

Customer IDs instead of names, and Fatima (no orders) is missing: both are fixed with a join in
chapter 6.

Grouping by several columns (one group per **combination**; NULLs form one group):

```sql
SELECT country, city, count(*) FROM customers GROUP BY country, city ORDER BY country, city;
```

```text
  country  |   city    | count
-----------+-----------+-------
 Germany   | Berlin    |     1
 India     | Bengaluru |     1
 India     | Mumbai    |     1
 Singapore | (null)    |     1
 UAE       | Dubai     |     1
 USA       | Austin    |     1
(6 rows)
```

### Grouping by an expression: monthly reports

```sql
SELECT date_trunc('month', placed_at) AS month,
       count(*)                       AS orders,
       sum(total)                     AS revenue
FROM orders
WHERE status <> 'cancelled'
GROUP BY date_trunc('month', placed_at)
ORDER BY month;
```

```text
         month          | orders | revenue
------------------------+--------+---------
 2026-08-01 00:00:00+00 |      1 |   89.99
 2026-09-01 00:00:00+00 |      1 |  114.49
 2026-10-01 00:00:00+00 |      2 |  328.98
 2026-11-01 00:00:00+00 |      5 |  889.99
(4 rows)
```

A display-friendly version, grouping by the alias (allowed in `GROUP BY`):

```sql
SELECT to_char(placed_at, 'YYYY-MM') AS month, count(*) AS orders, sum(total) AS revenue
FROM orders
WHERE status <> 'cancelled'
GROUP BY month
ORDER BY month;
```

```text
  month  | orders | revenue
---------+--------+---------
 2026-08 |      1 |   89.99
 2026-09 |      1 |  114.49
 2026-10 |      2 |  328.98
 2026-11 |      5 |  889.99
(4 rows)
```

> ⚠️ Months with **no** orders do not appear at all; there is no row to group. For charts that need
> every month, generate the months with `generate_series` and join (chapter 7).

> 🏭 **Time zones:** `date_trunc('month', placed_at)` uses the session time zone. An order placed at
> 23:30 on 31 October in New York is already November in UTC. For user-facing reports, convert
> first: `date_trunc('month', placed_at AT TIME ZONE 'America/New_York')`.

---

## 2.12 HAVING

🟢 **Essential**

`HAVING` filters **groups**, after aggregation. `WHERE` filters **rows**, before aggregation.

```sql
-- Customers with at least 2 orders
SELECT customer_id, count(*) AS orders
FROM orders
GROUP BY customer_id
HAVING count(*) >= 2
ORDER BY orders DESC, customer_id;
```

```text
 customer_id | orders
-------------+--------
           1 |      3
           4 |      3
           2 |      2
(3 rows)
```

Trying the same with `WHERE` fails, because aggregates do not exist yet at the `WHERE` stage:

```text
ERROR:  aggregate functions are not allowed in WHERE
```

### WHERE and HAVING together

"Active product categories whose average price is above 50":

```sql
SELECT category, round(avg(price), 2) AS avg_price
FROM products
WHERE is_active                -- 1. drop inactive products (rows)
GROUP BY category              -- 2. group the remaining rows
HAVING avg(price) > 50         -- 3. drop groups with a low average
ORDER BY avg_price DESC;
```

```text
  category   | avg_price
-------------+-----------
 Furniture   |    274.33
 Electronics |    131.16
(2 rows)
```

Electronics now averages 131.16 instead of 113.12, because the inactive HD Webcam was removed by
`WHERE` before averaging.

```mermaid
flowchart LR
    A["All rows"] -->|"WHERE<br/>(row filter)"| B["Matching rows"]
    B -->|"GROUP BY"| C["Groups"]
    C -->|"aggregates"| D["One row per group"]
    D -->|"HAVING<br/>(group filter)"| E["Matching groups"]
    E -->|"ORDER BY, LIMIT"| F["Result"]
```

```text
┌───────────────────┬──────────────────────────┬─────────────────────┐
│                   │ WHERE                    │ HAVING              │
╞═══════════════════╪══════════════════════════╪═════════════════════╡
│ Filters           │ Individual rows          │ Groups              │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Runs              │ Before GROUP BY          │ After GROUP BY      │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Can use           │ No                       │ Yes                 │
│ aggregates        │                          │                     │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Can use plain     │ Yes                      │ Only grouped        │
│ columns           │                          │ columns             │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Performance       │ Reduces work early; can  │ Runs after all      │
│                   │ use indexes              │ grouping work       │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ MongoDB           │ $match before $group     │ $match after $group │
│ equivalent        │                          │                     │
└───────────────────┴──────────────────────────┴─────────────────────┘
```

**Rule:** put every condition that does not need an aggregate in `WHERE`, so PostgreSQL throws rows
away as early as possible.

---

## 2.13 CASE expressions

🟢 **Essential**

`CASE` is SQL's **if / else if / else**. It is an expression, so it returns a value and can be used
anywhere a value is allowed: `SELECT`, `WHERE`, `ORDER BY`, `GROUP BY`, inside aggregates, and in
`UPDATE ... SET`.

### Searched CASE (the general form)

```sql
CASE
    WHEN condition1 THEN result1
    WHEN condition2 THEN result2
    ELSE default_result
END
```

Conditions are checked **top to bottom; the first true one wins**.

```sql
SELECT name, price,
       CASE
           WHEN price < 25  THEN 'budget'
           WHEN price < 100 THEN 'mid-range'
           ELSE 'premium'
       END AS price_band
FROM products
ORDER BY price;
```

```text
        name         | price  | price_band
---------------------+--------+------------
 USB-C Cable         |   9.99 | budget
 Notebook Set        |  12.00 | budget
 Wireless Mouse      |  24.50 | budget
 Laptop Stand        |  39.99 | mid-range
 Desk Lamp           |  45.00 | mid-range
 HD Webcam           |  59.00 | mid-range
 Mechanical Keyboard |  89.99 | mid-range
 27-inch Monitor     | 279.00 | premium
 Ergonomic Chair     | 329.00 | premium
 Standing Desk       | 449.00 | premium
(10 rows)
```

The second branch does not need `price >= 25`; any row reaching it has already failed the first.

### Simple CASE (compare one value)

```sql
SELECT id, status,
       CASE status
           WHEN 'pending'   THEN 'Awaiting shipment'
           WHEN 'shipped'   THEN 'On the way'
           WHEN 'delivered' THEN 'Delivered'
           ELSE 'Cancelled'
       END AS label
FROM orders
WHERE customer_id = 4
ORDER BY id;
```

```text
 id |  status   |       label
----+-----------+-------------------
  6 | pending   | Awaiting shipment
  7 | delivered | Delivered
  8 | shipped   | On the way
(3 rows)
```

Simple CASE uses `=`, so `CASE x WHEN NULL` never matches. Use the searched form with `IS NULL`.

### No ELSE means NULL

```sql
SELECT name, stock,
       CASE
           WHEN stock = 0  THEN 'Out of stock'
           WHEN stock < 10 THEN 'Only ' || stock || ' left'
       END AS badge
FROM products
WHERE stock < 30
ORDER BY stock;
```

```text
        name         | stock |    badge
---------------------+-------+--------------
 Standing Desk       |     0 | Out of stock
 HD Webcam           |     0 | Out of stock
 Ergonomic Chair     |     5 | Only 5 left
 27-inch Monitor     |     8 | Only 8 left
 Mechanical Keyboard |    25 | (null)
(5 rows)
```

Handy for UI badges: the front end shows a badge only when the value is not null.

### CASE and NULL

```sql
SELECT name,
       CASE
           WHEN rating >= 4.5 THEN 'top rated'
           WHEN rating <  4.5 THEN 'ok'
           ELSE 'not rated yet'
       END AS rating_label
FROM products
WHERE category = 'Furniture';
```

```text
      name       | rating_label
-----------------+---------------
 Standing Desk   | top rated
 Ergonomic Chair | not rated yet
 Desk Lamp       | ok
(3 rows)
```

For the NULL rating, both conditions are unknown (not true), so `ELSE` handles it.

### CASE with GROUP BY: bucketing

```sql
SELECT CASE
           WHEN price < 25  THEN 'budget'
           WHEN price < 100 THEN 'mid-range'
           ELSE 'premium'
       END AS price_band,
       count(*) AS products
FROM products
GROUP BY price_band
ORDER BY min(price);
```

```text
 price_band | products
------------+----------
 budget     |        3
 mid-range  |        4
 premium    |        3
(3 rows)
```

`ORDER BY min(price)` sorts the bands in a natural order instead of alphabetically.

### CASE inside aggregates (pivoting)

Before `FILTER` existed, this was the standard way to count conditionally, and you will see it in
every codebase:

```sql
SELECT count(CASE WHEN status = 'delivered' THEN 1 END)                 AS delivered,
       count(CASE WHEN status = 'pending' THEN 1 END)                   AS pending,
       sum(CASE WHEN coupon_code IS NOT NULL THEN total ELSE 0 END)     AS coupon_revenue
FROM orders;
```

```text
 delivered | pending | coupon_revenue
-----------+---------+----------------
         4 |       2 |         665.00
(1 row)
```

`count(CASE WHEN ... THEN 1 END)` works because the CASE returns NULL for non-matching rows and
`count(expression)` skips NULLs. In PostgreSQL, `count(*) FILTER (WHERE ...)` is clearer.

### Custom sort order

```sql
SELECT id, status, placed_at
FROM orders
ORDER BY CASE status
             WHEN 'pending'   THEN 1
             WHEN 'shipped'   THEN 2
             WHEN 'delivered' THEN 3
             ELSE 4
         END,
         placed_at DESC;
```

```text
 id |  status   |       placed_at
----+-----------+------------------------
  9 | pending   | 2026-11-27 07:55:00+00
  6 | pending   | 2026-11-25 20:10:00+00
  8 | shipped   | 2026-11-20 16:45:00+00
 10 | shipped   | 2026-11-18 13:00:00+00
  3 | shipped   | 2026-11-02 09:05:00+00
  5 | delivered | 2026-10-20 08:00:00+00
  2 | delivered | 2026-10-12 18:40:00+00
  1 | delivered | 2026-09-05 10:15:00+00
  7 | delivered | 2026-08-14 11:30:00+00
  4 | cancelled | 2026-11-04 14:22:00+00
(10 rows)
```

A support dashboard showing work that needs action first.

### CASE on aggregates: customer tiers

```sql
SELECT customer_id,
       sum(total) AS spent,
       CASE
           WHEN sum(total) >= 400 THEN 'gold'
           WHEN sum(total) >= 100 THEN 'silver'
           ELSE 'bronze'
       END AS tier
FROM orders
WHERE status <> 'cancelled'
GROUP BY customer_id
ORDER BY spent DESC;
```

```text
 customer_id | spent  |  tier
-------------+--------+--------
           4 | 475.99 | gold
           2 | 449.00 | gold
           1 | 438.49 | gold
           3 |  49.98 | bronze
           5 |   9.99 | bronze
(5 rows)
```

### CASE rules and gotchas

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ Rule               │ Detail                                        │
╞════════════════════╪═══════════════════════════════════════════════╡
│ All branches must  │ CASE WHEN true THEN 1 ELSE 'x' END fails:     │
│ have compatible    │ invalid input syntax for type integer: "x"    │
│ types              │                                               │
├────────────────────┼───────────────────────────────────────────────┤
│ First true WHEN    │ Order the branches from most specific to      │
│ wins               │ least                                         │
├────────────────────┼───────────────────────────────────────────────┤
│ No ELSE means NULL │ Add ELSE when NULL is not acceptable          │
├────────────────────┼───────────────────────────────────────────────┤
│ Branches are       │ CASE WHEN d = 0 THEN 0 ELSE n / d END avoids  │
│ evaluated lazily   │ division by zero at run time (but constant    │
│                    │ expressions may still be evaluated early by   │
│                    │ the planner)                                  │
├────────────────────┼───────────────────────────────────────────────┤
│ CASE in WHERE is   │ Rewrite as plain AND/OR conditions; they are  │
│ usually a smell    │ easier to read and to index                   │
└────────────────────┴───────────────────────────────────────────────┘
```

🍃 MongoDB: `$cond` (if/then/else) and `$switch` (branches/default) in the aggregation pipeline.
JavaScript: `if/else` or a `switch`, but evaluated in the database, before data reaches your app.

---

## 2.14 The logical order of a SELECT

🟢 **Essential** — once you know this, most "why does this error?" questions answer themselves.

You **write** a query in one order, but PostgreSQL **logically evaluates** it in another:

```mermaid
flowchart TD
    F["1. FROM / JOIN<br/>which rows exist"] --> W["2. WHERE<br/>filter rows"]
    W --> G["3. GROUP BY<br/>form groups"]
    G --> H["4. HAVING<br/>filter groups"]
    H --> S["5. SELECT<br/>compute expressions and aliases"]
    S --> D["6. DISTINCT<br/>remove duplicates"]
    D --> O["7. ORDER BY<br/>sort"]
    O --> L["8. LIMIT / OFFSET<br/>cut the result"]
```

```text
┌──────┬─────────────┬───────────────────────────────────────────────┐
│ Step │ Clause      │ Consequence                                   │
╞══════╪═════════════╪═══════════════════════════════════════════════╡
│ 1    │ FROM        │ Table aliases (p, o) are defined here, so     │
│      │             │ every later clause can use them               │
├──────┼─────────────┼───────────────────────────────────────────────┤
│ 2    │ WHERE       │ Runs before SELECT: column aliases do not     │
│      │             │ exist yet; aggregates are not allowed         │
├──────┼─────────────┼───────────────────────────────────────────────┤
│ 3    │ GROUP BY    │ From here on, only grouped columns and        │
│      │             │ aggregates are available                      │
├──────┼─────────────┼───────────────────────────────────────────────┤
│ 4    │ HAVING      │ Aggregates allowed; SELECT aliases still not  │
│      │             │ available (repeat the expression)             │
├──────┼─────────────┼───────────────────────────────────────────────┤
│ 5    │ SELECT      │ Expressions and aliases are computed now      │
├──────┼─────────────┼───────────────────────────────────────────────┤
│ 6    │ DISTINCT    │ Works on the computed SELECT list             │
├──────┼─────────────┼───────────────────────────────────────────────┤
│ 7    │ ORDER BY    │ Can use SELECT aliases, because they now      │
│      │             │ exist                                         │
├──────┼─────────────┼───────────────────────────────────────────────┤
│ 8    │ LIMIT /     │ Last: "top 10" only makes sense after sorting │
│      │ OFFSET      │                                               │
└──────┴─────────────┴───────────────────────────────────────────────┘
```

This is the **logical** order, which defines what each clause can see. The planner may physically
execute things differently (for example using an index to read rows already sorted), but the
result is always as if this order were followed.

🍃 **MongoDB comparison:** an aggregation pipeline is executed in the order **you** write the
stages (`$match → $group → $match → $project → $sort → $limit`). SQL fixes the order for you; the
mapping is: `WHERE = first $match`, `GROUP BY = $group`, `HAVING = $match after $group`,
`SELECT = $project`, `ORDER BY = $sort`, `LIMIT = $limit`.

---

# Part C — Changing data

> Running the examples in this part changes the sample data. Reload
> [sql/02-sample-data.sql](sql/02-sample-data.sql) afterwards to reset.

## 2.15 INSERT

🟢 **Essential**

### Syntax

```sql
INSERT INTO table_name (column1, column2, ...)
VALUES (value1, value2, ...) [, (...), ...]
[ ON CONFLICT ... ]
[ RETURNING columns ];
```

### Single row, using defaults

```sql
INSERT INTO products (sku, name, category, price)
VALUES ('HP-011', 'Headphones', 'Electronics', 129.00);
```

```text
INSERT 0 1
```

Columns not listed get their `DEFAULT` (or NULL if there is no default):

```sql
SELECT id, sku, name, stock, is_active, rating FROM products WHERE sku = 'HP-011';
```

```text
 id |  sku   |    name    | stock | is_active | rating
----+--------+------------+-------+-----------+--------
 11 | HP-011 | Headphones |     0 | t         | (null)
(1 row)
```

You can also write the keyword `DEFAULT` as a value: `VALUES ('HP-011', ..., DEFAULT)`.

> **Always list the columns.** `INSERT INTO products VALUES (...)` without a column list depends
> on the physical column order and breaks as soon as a column is added.

### Multiple rows and RETURNING

```sql
INSERT INTO products (sku, name, category, price, stock)
VALUES ('PN-012', 'Gel Pen Pack', 'Stationery', 6.50, 300),
       ('MP-013', 'Mouse Pad XL', 'Accessories', 14.99, 80)
RETURNING id, sku, name;
```

```text
 id |  sku   |     name
----+--------+--------------
 12 | PN-012 | Gel Pen Pack
 13 | MP-013 | Mouse Pad XL
(2 rows)

INSERT 0 2
```

One multi-row `INSERT` is much faster than many single-row ones (one round trip, one transaction).
🍃 MongoDB: `insertMany()`. `RETURNING` is how your API responds with the created resource
(including generated `id` and defaults) without a second query.

### Type and constraint errors

The database validates every value:

```sql
INSERT INTO products (sku, name, category, price) VALUES ('XX-1', 'Bad', 'Misc', 'abc');
```

```text
ERROR:  invalid input syntax for type numeric: "abc"
LINE 1: ...ame, category, price) VALUES ('XX-1', 'Bad', 'Misc', 'abc');
                                                                ^
```

A multi-row `INSERT` is **all or nothing**: if any row fails, no rows are inserted.

### INSERT ... SELECT: copy query results into a table

```sql
CREATE TABLE newsletter_subscribers (
    email         text PRIMARY KEY,
    name          text NOT NULL,
    subscribed_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO newsletter_subscribers (email, name)
SELECT email, full_name FROM customers WHERE country = 'India';
```

```text
INSERT 0 2
```

Useful for backfills, archiving and data migrations: the data never leaves the database.

### Upsert: INSERT ... ON CONFLICT

🟡 **Important** — extremely common in APIs and sync jobs.

Inserting a SKU that already exists violates the `UNIQUE` constraint:

```text
ERROR:  duplicate key value violates unique constraint "products_sku_key"
DETAIL:  Key (sku)=(CB-007) already exists.
```

`ON CONFLICT` says what to do instead:

```sql
-- Insert, or if the SKU exists: update the price and add to the stock
INSERT INTO products (sku, name, category, price, stock)
VALUES ('CB-007', 'USB-C Cable', 'Accessories', 8.99, 50)
ON CONFLICT (sku) DO UPDATE
SET price = EXCLUDED.price,
    stock = products.stock + EXCLUDED.stock
RETURNING id, sku, price, stock;
```

```text
 id |  sku   | price | stock
----+--------+-------+-------
  7 | CB-007 |  8.99 |   550
(1 row)

INSERT 0 1
```

- `ON CONFLICT (sku)` names the unique column(s) that define "already exists". There must be a
  unique constraint or unique index on exactly those columns.
- `EXCLUDED` is the row you **tried** to insert; `products` is the existing row.
- The whole operation is **atomic**: no race condition between "check if exists" and "insert".

Ignore duplicates instead:

```sql
INSERT INTO products (sku, name, category, price)
VALUES ('CB-007', 'USB-C Cable', 'Accessories', 9.99)
ON CONFLICT (sku) DO NOTHING
RETURNING id;
```

```text
 id
----
(0 rows)

INSERT 0 0
```

With `DO NOTHING`, `RETURNING` returns no row for the skipped insert, so your code can tell
"created" from "already existed".

🍃 MongoDB: `updateOne(filter, { $set: ... }, { upsert: true })`.

```text
┌────────────────────┬────────────┬──────────────────────────────────┐
│ Approach           │ Race-safe? │ Notes                            │
╞════════════════════╪════════════╪══════════════════════════════════╡
│ SELECT, then       │ No         │ Two requests can both see "not   │
│ INSERT if not      │            │ found" and both insert (one      │
│ found (in app      │            │ fails on UNIQUE, or duplicates   │
│ code)              │            │ appear if there is no            │
│                    │            │ constraint)                      │
├────────────────────┼────────────┼──────────────────────────────────┤
│ INSERT ... ON      │ Yes        │ The standard upsert              │
│ CONFLICT DO UPDATE │            │                                  │
├────────────────────┼────────────┼──────────────────────────────────┤
│ INSERT ... ON      │ Yes        │ Idempotent "create if missing"   │
│ CONFLICT DO        │            │                                  │
│ NOTHING            │            │                                  │
├────────────────────┼────────────┼──────────────────────────────────┤
│ MERGE (PostgreSQL  │ Mostly     │ SQL-standard; flexible, but ON   │
│ 15+)               │            │ CONFLICT is simpler and safer    │
│                    │            │ under concurrency for upserts    │
└────────────────────┴────────────┴──────────────────────────────────┘
```

---

## 2.16 UPDATE

🟢 **Essential**

### Syntax

```sql
UPDATE table_name
SET column1 = expression1, column2 = expression2, ...
[ FROM other_tables ]
[ WHERE condition ]
[ RETURNING columns ];
```

```sql
UPDATE products SET price = 84.99 WHERE sku = 'KB-001';
```

```text
UPDATE 1
```

The command tag tells you how many rows changed. **Check it in your code**: `UPDATE 0` usually means
"not found" (return 404).

### Updating from the current value

```sql
UPDATE products SET stock = stock - 2 WHERE sku = 'MN-003' RETURNING sku, stock;
```

```text
  sku   | stock
--------+-------
 MN-003 |     6
(1 row)

UPDATE 1
```

`stock = stock - 2` is computed **inside the database**, atomically. Compare with the common
MongoDB/ORM anti-pattern of reading the value into JavaScript, subtracting, and writing it back:
two concurrent requests then both read 8 and both write 6, losing one sale.
🍃 MongoDB: `$inc: { stock: -2 }`.

### Several columns, many rows

```sql
-- 10% off all furniture
UPDATE products
SET price = round(price * 0.9, 2),
    is_active = true
WHERE category = 'Furniture'
RETURNING name, price;
```

```text
      name       | price
-----------------+--------
 Standing Desk   | 404.10
 Ergonomic Chair | 296.10
 Desk Lamp       |  40.50
(3 rows)

UPDATE 3
```

One statement updates every matching row; no loop in application code. 🍃 `updateMany()`.

### Constraints protect updates too

```sql
UPDATE products SET stock = stock - 10 WHERE sku = 'CH-005';    -- only 5 in stock
```

```text
ERROR:  new row for relation "products" violates check constraint "products_stock_check"
DETAIL:  Failing row contains (5, CH-005, Ergonomic Chair, Furniture, 296.10, -5, t, null).
```

The `CHECK (stock >= 0)` constraint prevents overselling, even under concurrent requests.

### Conditional updates (state transitions)

Put the expected current state in the `WHERE` clause:

```sql
UPDATE orders
SET status = 'shipped', shipped_at = now()
WHERE id = 9 AND status = 'pending'
RETURNING id, status;
```

```text
 id | status
----+---------
  9 | shipped
(1 row)

UPDATE 1
```

Running it a second time:

```text
 id | status
----+--------
(0 rows)

UPDATE 0
```

The order is no longer pending, so nothing changes. This makes the operation **safe to retry**
and prevents two workers from shipping the same order. Your code treats `UPDATE 0` as "already
shipped or not found".

### UPDATE ... FROM: update based on another table

```sql
-- Give every order from German customers the VIP coupon
UPDATE orders o
SET coupon_code = 'VIP'
FROM customers c
WHERE o.customer_id = c.id
  AND c.country = 'Germany'
RETURNING o.id, o.coupon_code;
```

```text
 id | coupon_code
----+-------------
  9 | VIP
(1 row)

UPDATE 1
```

`FROM` adds another table, and `WHERE` says how the rows match (a join; chapter 6 explains joins).

### ⚠️ UPDATE without WHERE changes every row

```sql
BEGIN;
UPDATE products SET price = 0;     -- forgot the WHERE!
```

```text
UPDATE 13
```

Every product is now free. Because we started a transaction with `BEGIN`, we can undo it:

```sql
ROLLBACK;
SELECT name, price FROM products ORDER BY id LIMIT 2;
```

```text
        name         | price
---------------------+-------
 Mechanical Keyboard | 84.99
 Wireless Mouse      | 24.50
(2 rows)
```

Without `BEGIN`, psql **auto-commits** every statement, and the only way back is a backup.
Section 2.18 turns this into a habit.

---

## 2.17 DELETE and TRUNCATE

🟢 **Essential**

### DELETE

```sql
DELETE FROM table_name
[ USING other_tables ]
[ WHERE condition ]
[ RETURNING columns ];
```

```sql
DELETE FROM newsletter_subscribers WHERE email = 'dina@example.com';
```

```text
DELETE 1
```

```sql
DELETE FROM products
WHERE stock = 0 AND is_active = false
RETURNING sku, name;
```

```text
  sku   |   name
--------+-----------
 WC-008 | HD Webcam
(1 row)

DELETE 1
```

`RETURNING` on `DELETE` is useful for audit logs and for telling the client what was removed.

### Foreign keys protect related data

```sql
DELETE FROM customers WHERE id = 1;
```

```text
ERROR:  update or delete on table "customers" violates foreign key constraint "orders_customer_id_fkey" on table "orders"
DETAIL:  Key (id)=(1) is still referenced from table "orders".
```

Asha has orders, so PostgreSQL refuses to leave orphaned orders behind. In MongoDB this delete
would succeed and leave orders pointing at a customer that no longer exists. You decide the
behaviour per relationship with `ON DELETE CASCADE / SET NULL / RESTRICT` (chapter 5).

### Soft delete

Many applications never physically delete business records. Instead they mark them:

```sql
ALTER TABLE customers ADD COLUMN deleted_at timestamptz;

UPDATE customers SET deleted_at = now() WHERE id = 6;              -- "delete"

SELECT id, full_name FROM customers WHERE deleted_at IS NULL;      -- normal queries
```

```text
┌──────────────────────┬──────────────┬──────────────────────────────┐
│                      │ Hard delete  │ Soft delete (deleted_at)     │
│                      │ (DELETE)     │                              │
╞══════════════════════╪══════════════╪══════════════════════════════╡
│ Data recoverable     │ Only from    │ Yes, set deleted_at = NULL   │
│                      │ backups      │                              │
├──────────────────────┼──────────────┼──────────────────────────────┤
│ Audit / history      │ Lost         │ Kept                         │
├──────────────────────┼──────────────┼──────────────────────────────┤
│ Every query must     │ No           │ Yes: WHERE deleted_at IS     │
│ filter               │              │ NULL (easy to forget)        │
├──────────────────────┼──────────────┼──────────────────────────────┤
│ UNIQUE constraints   │ Simple       │ Need partial unique indexes  │
│                      │              │ (ch 08) so a deleted email   │
│                      │              │ can be re-registered         │
├──────────────────────┼──────────────┼──────────────────────────────┤
│ Privacy laws (GDPR   │ Satisfies    │ You may still need a real    │
│ "right to be         │ them         │ delete or anonymization      │
│ forgotten")          │              │                              │
├──────────────────────┼──────────────┼──────────────────────────────┤
│ Table size           │ Stays small  │ Grows; archive old rows      │
└──────────────────────┴──────────────┴──────────────────────────────┘
```

### TRUNCATE

```sql
TRUNCATE newsletter_subscribers;
```

```text
TRUNCATE TABLE
```

```text
┌────────────────────┬───────────────────────┬───────────────────────┐
│                    │ DELETE FROM t         │ TRUNCATE t            │
╞════════════════════╪═══════════════════════╪═══════════════════════╡
│ Removes            │ Rows matching WHERE   │ All rows, always      │
│                    │ (or all)              │                       │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Speed on large     │ Slow (row by row,     │ Instant (drops the    │
│ tables             │ leaves dead rows for  │ data files)           │
│                    │ VACUUM)               │                       │
├────────────────────┼───────────────────────┼───────────────────────┤
│ RETURNING          │ Yes                   │ No                    │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Fires row triggers │ Yes                   │ No                    │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Resets identity    │ No                    │ Only with TRUNCATE t  │
│                    │                       │ RESTART IDENTITY      │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Blocked by foreign │ Only if referenced    │ Always, unless        │
│ keys from other    │ rows exist            │ CASCADE or truncating │
│ tables             │                       │ them together         │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Lock               │ Row locks             │ Exclusive lock on the │
│                    │                       │ whole table           │
├────────────────────┼───────────────────────┼───────────────────────┤
│ Typical use        │ Application logic     │ Test setup, staging   │
│                    │                       │ tables, resetting dev │
│                    │                       │ data                  │
└────────────────────┴───────────────────────┴───────────────────────┘
```

---

## 2.18 Writing data safely

🟡 **Important** — habits that prevent the "I just updated every row in production" moment.

### 1. Preview with SELECT, then change

Write the `WHERE` clause as a `SELECT` first and check the row count:

```sql
SELECT id, status, placed_at FROM orders
WHERE status = 'pending' AND placed_at < '2026-11-27';     -- how many? which ones?
```

Only then turn it into the `UPDATE` or `DELETE`, reusing the exact same `WHERE`.

### 2. Wrap manual changes in a transaction

```sql
BEGIN;

UPDATE orders
SET status = 'cancelled'
WHERE status = 'pending' AND placed_at < '2026-11-27'
RETURNING id, status, placed_at;
```

```text
 id |  status   |       placed_at
----+-----------+------------------------
  6 | cancelled | 2026-11-25 20:10:00+00
(1 row)

UPDATE 1
```

```sql
-- Looks right?  COMMIT;     Looks wrong?  ROLLBACK;
COMMIT;
```

Until `COMMIT`, nobody else sees the change, and `ROLLBACK` undoes it completely. (Do not leave a
transaction open for long: it holds locks. Chapter 9 explains why.)

### 3. Use RETURNING to see what actually changed

`RETURNING` shows the affected rows with their new values, so you never guess.

### 4. In application code: always parameterize

Never build SQL by concatenating user input. In Node.js:

```ts
// WRONG: SQL injection
await pool.query(`DELETE FROM orders WHERE id = ${req.params.id}`);

// RIGHT: parameterized ($1 is sent separately from the SQL text)
await pool.query('DELETE FROM orders WHERE id = $1', [req.params.id]);
```

Chapter 13 covers this in depth.

### Write statements in MongoDB terms

```text
┌─────────────────────────────────────┬──────────────────────────────┐
│ MongoDB                             │ PostgreSQL                   │
╞═════════════════════════════════════╪══════════════════════════════╡
│ insertOne(doc)                      │ INSERT INTO t (...) VALUES   │
│                                     │ (...) RETURNING *            │
├─────────────────────────────────────┼──────────────────────────────┤
│ insertMany([...])                   │ INSERT INTO t (...) VALUES   │
│                                     │ (...), (...), ...            │
├─────────────────────────────────────┼──────────────────────────────┤
│ updateOne({_id}, {$set: {...}})     │ UPDATE t SET ... WHERE id =  │
│                                     │ $1                           │
├─────────────────────────────────────┼──────────────────────────────┤
│ updateMany(filter, {$set})          │ UPDATE t SET ... WHERE ...   │
├─────────────────────────────────────┼──────────────────────────────┤
│ $inc: { stock: -1 }                 │ SET stock = stock - 1        │
├─────────────────────────────────────┼──────────────────────────────┤
│ updateOne(f, u, {upsert: true})     │ INSERT ... ON CONFLICT (...) │
│                                     │ DO UPDATE SET ...            │
├─────────────────────────────────────┼──────────────────────────────┤
│ findOneAndUpdate(...,               │ UPDATE ... RETURNING *       │
│ {returnDocument: 'after'})          │                              │
├─────────────────────────────────────┼──────────────────────────────┤
│ deleteOne / deleteMany              │ DELETE FROM t WHERE ...      │
├─────────────────────────────────────┼──────────────────────────────┤
│ collection.deleteMany({})           │ TRUNCATE t (or DELETE FROM   │
│                                     │ t)                           │
├─────────────────────────────────────┼──────────────────────────────┤
│ result.modifiedCount                │ Command tag: UPDATE n        │
│                                     │ (rowCount in the pg driver)  │
└─────────────────────────────────────┴──────────────────────────────┘
```

---

## Common mistakes

```text
┌─────────────────────────┬───────────────────┬──────────────────────┐
│ Mistake                 │ What happens      │ Fix                  │
╞═════════════════════════╪═══════════════════╪══════════════════════╡
│ WHERE col = NULL        │ Never matches     │ WHERE col IS NULL    │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ Forgetting that WHERE   │ rating < 4        │ Add OR col IS NULL   │
│ drops NULL rows         │ silently excludes │ when needed          │
│                         │ unrated products  │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ NOT IN with a list or   │ Returns no rows   │ NOT EXISTS (ch 06),  │
│ subquery containing     │ at all            │ or filter out NULLs  │
│ NULL                    │                   │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ Mixing AND and OR       │ AND binds first;  │ Always parenthesize  │
│ without parentheses     │ wrong rows        │                      │
│                         │ returned          │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ BETWEEN on timestamps   │ Misses everything │ >= start AND <       │
│                         │ after midnight of │ next_start           │
│                         │ the end date      │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ Integer division in     │ 3 / 4 = 0         │ Cast: 3::numeric / 4 │
│ percentages             │                   │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ LIMIT without ORDER BY  │ Random, changing  │ Always ORDER BY,     │
│                         │ rows              │ with a unique        │
│                         │                   │ tie-breaker          │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ Deep OFFSET pagination  │ Slow, duplicated  │ Keyset pagination    │
│ on big tables           │ / skipped rows    │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ Using a SELECT alias in │ column does not   │ Repeat the           │
│ WHERE or HAVING         │ exist             │ expression, or use a │
│                         │                   │ subquery/CTE         │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ Selecting a non-grouped │ must appear in    │ Group by it,         │
│ column with GROUP BY    │ the GROUP BY      │ aggregate it, or     │
│                         │ clause            │ sort + LIMIT         │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ HAVING for row-level    │ Slower; harder to │ Row conditions go in │
│ conditions              │ read              │ WHERE                │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ sum() returning NULL to │ null instead of 0 │ coalesce(sum(x), 0)  │
│ the app                 │ in JSON           │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ DISTINCT to hide a bad  │ Wrong numbers,    │ Fix the join         │
│ join                    │ slow query        │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ UPDATE / DELETE without │ Every row changed │ Preview with SELECT; │
│ WHERE                   │                   │ use BEGIN ... COMMIT │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ Read-modify-write in    │ Lost updates      │ SET stock = stock -  │
│ app code (stock = 8 - 2 │ under concurrency │ 2 in SQL             │
│ in JS)                  │                   │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ SELECT then INSERT for  │ Race condition,   │ INSERT ... ON        │
│ "create if missing"     │ duplicates        │ CONFLICT             │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ INSERT without a column │ Breaks when       │ Always list columns  │
│ list                    │ columns are added │                      │
├─────────────────────────┼───────────────────┼──────────────────────┤
│ Double quotes for       │ Treated as a      │ Single quotes for    │
│ string values           │ column name       │ values               │
└─────────────────────────┴───────────────────┴──────────────────────┘
```

---

## Best practices

1. **List columns explicitly** in `SELECT` and `INSERT` in application code.
2. **Every `ORDER BY` that feeds pagination ends with a unique column** (`id`).
3. **Use keyset pagination** for feeds and large tables; offset pagination only for small admin lists.
4. **Use half-open ranges** for dates and times: `>= start AND < end`.
5. **Think about NULL for every condition**: "what should happen to rows where this is unknown?"
6. **Filter early with `WHERE`**, use `HAVING` only for aggregate conditions.
7. **Use `FILTER (WHERE ...)`** for multiple counts in one query; `coalesce` sums for the API.
8. **Compute in SQL, atomically**: `SET stock = stock - $1`, not read-modify-write in JavaScript.
9. **Use `ON CONFLICT`** for upserts and idempotent creates.
10. **Use `RETURNING`** instead of a follow-up `SELECT`.
11. **Encode state transitions in `WHERE`** (`AND status = 'pending'`) and check the affected row count.
12. **Manual production changes**: preview with `SELECT`, run inside `BEGIN`, check `RETURNING`, then `COMMIT`.

---

## Key takeaways

- Clauses are **written** as `SELECT → FROM → WHERE → GROUP BY → HAVING → ORDER BY → LIMIT`, but
  **evaluated** as `FROM → WHERE → GROUP BY → HAVING → SELECT → DISTINCT → ORDER BY → LIMIT`.
  That is why aliases work in `ORDER BY` but not in `WHERE`.
- `WHERE` keeps rows where the condition is **true**; false **and NULL** rows are dropped.
- `NULL` means unknown: use `IS NULL`, `coalesce`, `nullif`, `IS DISTINCT FROM`, and beware `NOT IN`.
- `AND` binds tighter than `OR`; integer `/` integer truncates.
- Without `ORDER BY`, row order is undefined; add a unique tie-breaker for stable pagination.
- Keyset pagination beats `OFFSET` for large or changing data.
- `DISTINCT ON` returns the first row per group, PostgreSQL's shortcut for "latest per X".
- Aggregates ignore NULLs; `count(*)` counts rows; `sum` of nothing is NULL.
- Every selected column must be grouped or aggregated. `HAVING` filters groups, `WHERE` filters rows.
- `CASE` is an expression usable everywhere; the first true branch wins; no `ELSE` means NULL.
- `INSERT ... ON CONFLICT` is an atomic upsert; `RETURNING` gives back the affected rows.
- `UPDATE`/`DELETE` without `WHERE` hit every row: preview, wrap in a transaction, check counts.

---

## Practical exercise

Use the original sample data (reload [sql/02-sample-data.sql](sql/02-sample-data.sql) first).
Write one query for each task:

1. Active products in **Electronics or Accessories** priced under 50, cheapest first.
2. Customers **without a phone number**, showing their city or `'Unknown'`, sorted by name.
3. For each customer: number of non-cancelled orders and their revenue, only customers with more
   than 100 in revenue, highest first.
4. Count orders and sum their totals by **state**, where `pending` and `shipped` are `'open'` and
   `delivered` and `cancelled` are `'closed'`.
5. **Page 2** of products sorted by name, 4 products per page (offset pagination, with a
   tie-breaker).
6. Countries with **more than one** customer, with the customers' names in one comma-separated
   column.
7. An **upsert** that sets the price of SKU `KB-001` to 79.99 (inserting it if it did not exist),
   returning the row.
8. **Safely** cancel all pending orders placed before 27 November 2026: run it in a transaction,
   see which rows changed, then roll it back.

<details>
<summary><strong>Show solutions</strong></summary>

**1.**

```sql
SELECT name, category, price
FROM products
WHERE is_active
  AND category IN ('Electronics', 'Accessories')
  AND price < 50
ORDER BY price;
```

```text
      name      |  category   | price
----------------+-------------+-------
 USB-C Cable    | Accessories |  9.99
 Wireless Mouse | Electronics | 24.50
 Laptop Stand   | Accessories | 39.99
(3 rows)
```

`IN` avoids the AND/OR precedence trap you would hit with `category = 'Electronics' OR category =
'Accessories' AND ...`.

**2.**

```sql
SELECT full_name, coalesce(city, 'Unknown') AS city
FROM customers
WHERE phone IS NULL
ORDER BY full_name;
```

```text
 full_name  |  city
------------+---------
 Ben Carter | Austin
 Chen Li    | Unknown
 Eli Novak  | Berlin
(3 rows)
```

**3.**

```sql
SELECT customer_id, count(*) AS orders, sum(total) AS revenue
FROM orders
WHERE status <> 'cancelled'          -- row filter: WHERE
GROUP BY customer_id
HAVING sum(total) > 100              -- group filter: HAVING
ORDER BY revenue DESC;
```

```text
 customer_id | orders | revenue
-------------+--------+---------
           4 |      3 |  475.99
           2 |      1 |  449.00
           1 |      3 |  438.49
(3 rows)
```

**4.**

```sql
SELECT CASE WHEN status IN ('pending', 'shipped') THEN 'open' ELSE 'closed' END AS state,
       count(*)   AS orders,
       sum(total) AS amount
FROM orders
GROUP BY state
ORDER BY state;
```

```text
 state  | orders | amount
--------+--------+--------
 closed |      5 | 557.96
 open   |      5 | 889.99
(2 rows)
```

**5.**

```sql
SELECT id, name
FROM products
ORDER BY name, id
LIMIT 4 OFFSET 4;          -- (page 2 - 1) * 4
```

```text
 id |        name
----+---------------------
  6 | Laptop Stand
  1 | Mechanical Keyboard
  9 | Notebook Set
  4 | Standing Desk
(4 rows)
```

**6.**

```sql
SELECT country,
       count(*) AS customers,
       string_agg(full_name, ', ' ORDER BY full_name) AS names
FROM customers
GROUP BY country
HAVING count(*) > 1;
```

```text
 country | customers |        names
---------+-----------+---------------------
 India   |         2 | Asha Rao, Dina Shah
(1 row)
```

**7.**

```sql
INSERT INTO products (sku, name, category, price)
VALUES ('KB-001', 'Mechanical Keyboard', 'Electronics', 79.99)
ON CONFLICT (sku) DO UPDATE SET price = EXCLUDED.price
RETURNING id, sku, name, price, stock;
```

```text
 id |  sku   |        name         | price | stock
----+--------+---------------------+-------+-------
  1 | KB-001 | Mechanical Keyboard | 79.99 |    25
(1 row)

INSERT 0 1
```

Only `price` is in the `SET` list, so the existing `stock` (25) is kept.

**8.**

```sql
BEGIN;

UPDATE orders
SET status = 'cancelled'
WHERE status = 'pending'
  AND placed_at < '2026-11-27'
RETURNING id, status, placed_at;

ROLLBACK;
```

```text
 id |  status   |       placed_at
----+-----------+------------------------
  6 | cancelled | 2026-11-25 20:10:00+00
(1 row)

UPDATE 1
```

Order 9 is also pending, but was placed on 27 November at 07:55, so `< '2026-11-27'` (midnight)
correctly excludes it. After `ROLLBACK`, order 6 is pending again.

</details>

**Stretch goals** (answers appear in later chapters):

- Show each customer's **name** next to their revenue (needs a join, chapter 6).
- Include Fatima with revenue 0 (needs a `LEFT JOIN`, chapter 6).
- Show monthly revenue including months with zero orders (needs `generate_series`, chapter 7).

---

## Related files

- Previous: [01-PostgreSQL-Fundamentals.md](01-PostgreSQL-Fundamentals.md)
- Next: [03-Data-Types.md](03-Data-Types.md)
- Joins, subqueries and `NOT EXISTS`: [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md)
- Window functions (portable "top N per group"): [07-CTEs-and-Window-Functions.md](07-CTEs-and-Window-Functions.md)
- Indexes for `ORDER BY`, keyset pagination and `LIKE`: [08-Indexes.md](08-Indexes.md)
- Parameterized queries from Node.js: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)

**Sources**

- SELECT — <https://www.postgresql.org/docs/17/sql-select.html>
- INSERT and ON CONFLICT — <https://www.postgresql.org/docs/17/sql-insert.html>
- UPDATE — <https://www.postgresql.org/docs/17/sql-update.html>
- DELETE — <https://www.postgresql.org/docs/17/sql-delete.html>
- Comparison operators and NULL — <https://www.postgresql.org/docs/17/functions-comparison.html>
- Operator precedence — <https://www.postgresql.org/docs/17/sql-syntax-lexical.html#SQL-PRECEDENCE>
- Aggregate functions — <https://www.postgresql.org/docs/17/functions-aggregate.html>
- Conditional expressions (CASE, COALESCE, NULLIF) — <https://www.postgresql.org/docs/17/functions-conditional.html>
- Pattern matching — <https://www.postgresql.org/docs/17/functions-matching.html>
- Date/time functions — <https://www.postgresql.org/docs/17/functions-datetime.html>
