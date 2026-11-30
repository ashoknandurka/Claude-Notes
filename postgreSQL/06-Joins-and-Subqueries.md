# Chapter 6 — Joins and Subqueries

> **Goal of this chapter:** combine data from several tables confidently and correctly. You will
> learn every join type (INNER, LEFT, RIGHT, FULL, CROSS, SELF), the traps that silently produce
> wrong numbers (filters in the wrong clause, row multiplication when aggregating), subqueries of
> every kind, `EXISTS` and `NOT EXISTS`, `LATERAL` for "top N per group", set operations
> (`UNION`, `INTERSECT`, `EXCEPT`), how to return nested JSON to an API in one query instead of
> N+1 queries, and how PostgreSQL actually executes a join.
>
> **Prerequisites:** [02-SQL-Essentials.md](02-SQL-Essentials.md), [04-Database-Design.md](04-Database-Design.md),
> [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md).
> **Next:** [07-CTEs-and-Window-Functions.md](07-CTEs-and-Window-Functions.md)

---

## Table of contents

- [6.1 The sample shop database](#61-the-sample-shop-database)
- [6.2 What a join is](#62-what-a-join-is)
- [6.3 Join syntax: aliases, ON, USING, NATURAL](#63-join-syntax-aliases-on-using-natural)
- [6.4 INNER JOIN](#64-inner-join)
- [6.5 LEFT JOIN](#65-left-join)
- [6.6 ON vs WHERE in outer joins](#66-on-vs-where-in-outer-joins)
- [6.7 RIGHT JOIN](#67-right-join)
- [6.8 FULL OUTER JOIN](#68-full-outer-join)
- [6.9 CROSS JOIN](#69-cross-join)
- [6.10 SELF JOIN](#610-self-join)
- [6.11 Joining many tables](#611-joining-many-tables)
- [6.12 Joins and aggregation: the row-multiplication trap](#612-joins-and-aggregation-the-row-multiplication-trap)
- [6.13 Subqueries](#613-subqueries)
- [6.14 EXISTS, NOT EXISTS, IN and NOT IN](#614-exists-not-exists-in-and-not-in)
- [6.15 ANY, ALL and row comparisons](#615-any-all-and-row-comparisons)
- [6.16 LATERAL joins: "for each row, run this query"](#616-lateral-joins-for-each-row-run-this-query)
- [6.17 Set operations: UNION, INTERSECT, EXCEPT](#617-set-operations-union-intersect-except)
- [6.18 Nested JSON for APIs, and the N+1 problem](#618-nested-json-for-apis-and-the-n1-problem)
- [6.19 How PostgreSQL executes joins](#619-how-postgresql-executes-joins)
- [6.20 Choosing the right tool](#620-choosing-the-right-tool)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 6.1 The sample shop database

🟢 **Essential**

All examples use a small shop with **deliberate gaps**, so that each join type returns something
different. The script is [sql/06-shop.sql](sql/06-shop.sql) (it is reused in chapter 7):

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/06-shop.sql   # load / reset
docker exec -it pg-learn psql -U dev -d shop                     # connect
```

Then run `\pset null '(null)'` so missing values are visible.

```mermaid
erDiagram
    categories |o--o{ categories : "parent of"
    categories |o--o{ products : "contains"
    customers  |o--o{ customers : "referred"
    customers  ||--o{ orders : "places"
    orders     ||--|{ order_items : "contains"
    products   ||--o{ order_items : "sold as"
    products   ||--o{ reviews : "receives"
    customers  ||--o{ reviews : "writes"
    customers {
        bigint id PK
        text email UK
        text full_name
        text country
        bigint referred_by FK
    }
    products {
        bigint id PK
        text sku UK
        text name
        bigint category_id FK "nullable"
        numeric price
    }
    orders {
        bigint id PK
        bigint customer_id FK
        text status
        timestamptz placed_at
    }
    order_items {
        bigint order_id PK,FK
        bigint product_id PK,FK
        integer quantity
        numeric unit_price
    }
    categories {
        bigint id PK
        text name UK
        bigint parent_id FK
    }
    reviews {
        bigint id PK
        bigint product_id FK
        bigint customer_id FK
        smallint rating
    }
```

`newsletter_subscribers (email, subscribed_at)` is **not** linked by a foreign key, and `colors` /
`sizes` are tiny lookup tables for `CROSS JOIN`.

The gaps to remember:

```text
┌────────────────────────┬──────┬────────────────────────────────────┐
│ Table                  │ Rows │ Gaps (what makes each join type    │
│                        │      │ interesting)                       │
╞════════════════════════╪══════╪════════════════════════════════════╡
│ customers              │ 6    │ Eli and Fatima have no orders;     │
│                        │      │ Ben, Chen and Dina were referred   │
│                        │      │ by someone                         │
├────────────────────────┼──────┼────────────────────────────────────┤
│ products               │ 7    │ Gift Card has no category; Gift    │
│                        │      │ Card and Bluetooth Speaker were    │
│                        │      │ never ordered                      │
├────────────────────────┼──────┼────────────────────────────────────┤
│ categories             │ 5    │ Electronics only has               │
│                        │      │ subcategories; Garden has no       │
│                        │      │ products                           │
├────────────────────────┼──────┼────────────────────────────────────┤
│ orders                 │ 7    │ Order 6 (Ben) is cancelled         │
├────────────────────────┼──────┼────────────────────────────────────┤
│ order_items            │ 9    │ Asha's order 7 bought Headphones   │
│                        │      │ at a discount (119.00 instead of   │
│                        │      │ 129.00)                            │
├────────────────────────┼──────┼────────────────────────────────────┤
│ reviews                │ 5    │ Asha wrote 3, Ben 1, Chen 1        │
├────────────────────────┼──────┼────────────────────────────────────┤
│ newsletter_subscribers │ 5    │ 3 are customers; guest1 and guest2 │
│                        │      │ are not                            │
└────────────────────────┴──────┴────────────────────────────────────┘
```

---

## 6.2 What a join is

🟢 **Essential**

A **join** combines rows from two tables into wider rows, by **matching** a condition, usually
"this foreign key equals that primary key".

```text
 orders                          customers
 id | customer_id | status       id | full_name
----+-------------+---------    ----+-----------
  3 |           2 | shipped        1 | Asha Rao
  4 |           3 | delivered      2 | Ben Carter
                                   3 | Chen Li

 orders JOIN customers ON customers.id = orders.customer_id

 id | customer_id | status    | id | full_name
----+-------------+-----------+----+------------
  3 |           2 | shipped   |  2 | Ben Carter      <- order 3 matched customer 2
  4 |           3 | delivered |  3 | Chen Li         <- order 4 matched customer 3
```

Conceptually, PostgreSQL considers every pair of rows (one from each table) and keeps the pairs
where the `ON` condition is true. The join **types** differ in what they do with rows that found
**no** partner:

```text
┌──────────┬─────────────────────────────────┬───────────────────────┐
│ Join     │ Rows from the left table        │ Rows from the right   │
│ type     │ without a match                 │ table without a match │
╞══════════╪═════════════════════════════════╪═══════════════════════╡
│ INNER    │ Dropped                         │ Dropped               │
│ JOIN     │                                 │                       │
├──────────┼─────────────────────────────────┼───────────────────────┤
│ LEFT     │ Kept, right columns NULL        │ Dropped               │
│ JOIN     │                                 │                       │
├──────────┼─────────────────────────────────┼───────────────────────┤
│ RIGHT    │ Dropped                         │ Kept, left columns    │
│ JOIN     │                                 │ NULL                  │
├──────────┼─────────────────────────────────┼───────────────────────┤
│ FULL     │ Kept, right columns NULL        │ Kept, left columns    │
│ JOIN     │                                 │ NULL                  │
├──────────┼─────────────────────────────────┼───────────────────────┤
│ CROSS    │ (no condition: every left row   │                       │
│ JOIN     │ paired with every right row)    │                       │
└──────────┴─────────────────────────────────┴───────────────────────┘
```

🍃 **MongoDB comparison:** `$lookup` is a LEFT JOIN that puts matches into an **array** field. In
SQL, each match becomes its **own row** (one row per order/customer pair). Remember this
difference; it explains the row-multiplication behaviour in section 6.12.

```js
// MongoDB: one document per order, customer embedded as an array
db.orders.aggregate([
  { $lookup: { from: "customers", localField: "customer_id", foreignField: "_id", as: "customer" } }
]);
```

---

## 6.3 Join syntax: aliases, ON, USING, NATURAL

🟢 **Essential**

### The standard form

```sql
SELECT o.id AS order_id, c.full_name, o.status
FROM orders o
JOIN customers c ON c.id = o.customer_id
ORDER BY o.id;
```

- `orders o` gives the table a short **alias**. Once aliased, refer to it only by the alias.
- `JOIN` alone means `INNER JOIN`.
- `ON` holds the **join condition**. Any boolean expression is allowed, but almost always it is an
  equality between a foreign key and a primary key.

### Qualify every column

Both tables have an `id` column, so an unqualified `id` is ambiguous:

```sql
SELECT id FROM orders JOIN customers ON customers.id = orders.customer_id LIMIT 1;
```

```text
ERROR:  column reference "id" is ambiguous
LINE 1: SELECT id FROM orders JOIN customers ON customers.id = order...
               ^
```

**Rule:** in any query with more than one table, prefix **every** column with its table alias,
even when it is not ambiguous today. A column added later to the other table would otherwise break
your query.

### USING and NATURAL

When the join columns have the **same name** in both tables, `USING` is a shorthand:

```sql
SELECT * FROM a1 JOIN b1 USING (customer_id);          -- customer_id appears once in the output
SELECT * FROM a1 JOIN b1 ON b1.customer_id = a1.customer_id;   -- customer_id appears twice
```

```text
 customer_id | x | y
-------------+---+---
           1 | a | b
(1 row)

 customer_id | x | customer_id | y
-------------+---+-------------+---
           1 | a |           1 | b
(1 row)
```

With the common naming convention (`customers.id` vs `orders.customer_id`), names differ, so `ON` is
what you will normally use.

`NATURAL JOIN` joins on **all** columns that happen to have the same name. **Never use it**: adding a
`created_at` or `name` column to one table silently changes the join condition.

```text
┌─────────────────────┬─────────────┬────────────────────────────────┐
│ Form                │ Use?        │ Notes                          │
╞═════════════════════╪═════════════╪════════════════════════════════╡
│ JOIN ... ON a.x =   │ Yes, always │ Explicit and robust            │
│ b.y                 │ fine        │                                │
├─────────────────────┼─────────────┼────────────────────────────────┤
│ JOIN ... USING      │ Fine when   │ Merges the column in SELECT *  │
│ (col)               │ names match │                                │
├─────────────────────┼─────────────┼────────────────────────────────┤
│ NATURAL JOIN        │ No          │ Join condition changes when    │
│                     │             │ columns are added              │
├─────────────────────┼─────────────┼────────────────────────────────┤
│ FROM a, b WHERE a.x │ Avoid       │ Easy to forget the condition   │
│ = b.y (old comma    │             │ and get a cross join; cannot   │
│ syntax)             │             │ express outer joins            │
└─────────────────────┴─────────────┴────────────────────────────────┘
```

---

## 6.4 INNER JOIN

🟢 **Essential**

An **inner join** returns only rows that have a match on **both** sides.

```sql
SELECT p.name AS product, c.name AS category
FROM products p
JOIN categories c ON c.id = p.category_id
ORDER BY p.id;
```

```text
       product       |       category
---------------------+----------------------
 Mechanical Keyboard | Computer Accessories
 Wireless Mouse      | Computer Accessories
 Headphones          | Audio
 Standing Desk       | Furniture
 Ergonomic Chair     | Furniture
 Bluetooth Speaker   | Audio
(6 rows)
```

There are 7 products, but only 6 rows: the **Gift Card has no category** (`category_id IS NULL`), so
it has no partner and disappears. `NULL = 1` is never true (chapter 2.6).

**When to use INNER JOIN:** when the related row **must** exist for the result to make sense: order
lines with their product, orders with their customer. With a `NOT NULL` foreign key, an inner join
never loses rows from the child side, because every child is guaranteed a parent.

> ⚠️ **INNER JOIN silently drops rows.** If a list in your UI is "missing items", the first thing to
> check is an inner join on a nullable column or on a relationship that is not guaranteed.

---

## 6.5 LEFT JOIN

🟢 **Essential** — the join you will write most often after INNER.

A **left (outer) join** keeps **every row from the left table**. When there is no match, the right
table's columns are `NULL`.

```sql
SELECT p.name AS product, c.name AS category
FROM products p
LEFT JOIN categories c ON c.id = p.category_id
ORDER BY p.id;
```

```text
       product       |       category
---------------------+----------------------
 Mechanical Keyboard | Computer Accessories
 Wireless Mouse      | Computer Accessories
 Headphones          | Audio
 Standing Desk       | Furniture
 Ergonomic Chair     | Furniture
 Gift Card           | (null)
 Bluetooth Speaker   | Audio
(7 rows)
```

All 7 products, the Gift Card with a NULL category.

### One-to-many: rows multiply

When the right side has **several** matches, the left row appears **once per match**:

```sql
SELECT c.full_name, o.id AS order_id, o.status
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
ORDER BY c.id, o.id;
```

```text
  full_name  | order_id |  status
-------------+----------+-----------
 Asha Rao    |        1 | delivered
 Asha Rao    |        2 | delivered
 Asha Rao    |        7 | shipped
 Ben Carter  |        3 | shipped
 Ben Carter  |        6 | cancelled
 Chen Li     |        4 | delivered
 Dina Shah   |        5 | pending
 Eli Novak   |   (null) | (null)
 Fatima Khan |   (null) | (null)
(9 rows)
```

Six customers become nine rows: Asha appears three times (three orders), and the two customers with
no orders appear once each, with NULLs. 🍃 This is `$lookup` + `$unwind` with
`preserveNullAndEmptyArrays: true`.

### Finding rows WITHOUT a match (anti-join)

"Customers who never ordered" is a LEFT JOIN where the right side is NULL:

```sql
SELECT c.full_name
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.id IS NULL
ORDER BY c.id;
```

```text
  full_name
-------------
 Eli Novak
 Fatima Khan
(2 rows)
```

Test a column that can **only** be NULL when there is no match: the right table's primary key
(`o.id`), not a nullable column like `o.shipped_at`. `NOT EXISTS` (section 6.14) expresses the same
idea more directly, and is usually preferred.

---

## 6.6 ON vs WHERE in outer joins

🟢 **Essential** — one of the most common SQL bugs in real applications.

For an **inner** join, a condition in `ON` or in `WHERE` gives the same result. For an **outer**
join, they mean different things:

- A condition in **`ON`** decides **which right-side rows match**. Left rows are kept regardless.
- A condition in **`WHERE`** filters the **result after the join**, which can remove the left rows
  you wanted to keep.

Goal: "every customer, with their delivered orders (if any)".

```sql
-- WRONG: the WHERE removes customers without a delivered order
SELECT c.full_name, o.id AS order_id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
WHERE o.status = 'delivered'
ORDER BY c.id, o.id;
```

```text
 full_name | order_id
-----------+----------
 Asha Rao  |        1
 Asha Rao  |        2
 Chen Li   |        4
(3 rows)
```

Ben, Dina, Eli and Fatima vanished. For customers without a delivered order, `o.status` is either
another value or NULL, and `WHERE` drops both. The LEFT JOIN has silently become an INNER JOIN.

```sql
-- RIGHT: the condition belongs to the join
SELECT c.full_name, o.id AS order_id
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'delivered'
ORDER BY c.id, o.id;
```

```text
  full_name  | order_id
-------------+----------
 Asha Rao    |        1
 Asha Rao    |        2
 Ben Carter  |   (null)
 Chen Li     |        4
 Dina Shah   |   (null)
 Eli Novak   |   (null)
 Fatima Khan |   (null)
(7 rows)
```

```text
┌───────────────────────┬───────────────┬────────────────────────────┐
│ Condition is about    │ Put it in     │ Example                    │
╞═══════════════════════╪═══════════════╪════════════════════════════╡
│ The left (preserved)  │ WHERE         │ WHERE c.country = 'India'  │
│ table                 │               │                            │
├───────────────────────┼───────────────┼────────────────────────────┤
│ Which right-side rows │ ON            │ ON o.customer_id = c.id    │
│ count as a match      │               │ AND o.status = 'delivered' │
├───────────────────────┼───────────────┼────────────────────────────┤
│ "No match at all"     │ WHERE         │ WHERE o.id IS NULL         │
│ (anti-join)           │ right.pk IS   │                            │
│                       │ NULL          │                            │
└───────────────────────┴───────────────┴────────────────────────────┘
```

### count(*) vs count(column) after a LEFT JOIN

Counting delivered orders per customer, correctly:

```sql
SELECT c.full_name, count(o.id) AS delivered_orders
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id AND o.status = 'delivered'
GROUP BY c.id, c.full_name
ORDER BY c.id;
```

```text
  full_name  | delivered_orders
-------------+------------------
 Asha Rao    |                2
 Ben Carter  |                0
 Chen Li     |                1
 Dina Shah   |                0
 Eli Novak   |                0
 Fatima Khan |                0
(6 rows)
```

`count(o.id)` counts only non-NULL values, so customers with no match get 0. With `count(*)`, every
row counts, including the "no match" row of NULLs:

```sql
SELECT c.full_name, count(*) AS wrong_count
FROM customers c
LEFT JOIN orders o ON o.customer_id = c.id
GROUP BY c.id, c.full_name
ORDER BY c.id;
```

```text
  full_name  | wrong_count
-------------+-------------
 Asha Rao    |           3
 Ben Carter  |           2
 Chen Li     |           1
 Dina Shah   |           1
 Eli Novak   |           1      <- has no orders
 Fatima Khan |           1      <- has no orders
(6 rows)
```

**Rule:** after a LEFT JOIN, count a **column from the right table** (its primary key).

Also note `GROUP BY c.id, c.full_name`: grouping by the primary key `c.id` would be enough on its
own (PostgreSQL knows every other column of `c` has one value per `id`); `full_name` is listed here
for readability.

---

## 6.7 RIGHT JOIN

🟢 **Essential** (to read), 🔵 **Optional** (to write)

A **right join** is a left join with the tables swapped: it keeps every row of the **right** table.

```sql
SELECT c.name AS category, p.name AS product
FROM products p
RIGHT JOIN categories c ON c.id = p.category_id
ORDER BY c.id, p.id;
```

```text
       category       |       product
----------------------+---------------------
 Electronics          | (null)
 Computer Accessories | Mechanical Keyboard
 Computer Accessories | Wireless Mouse
 Audio                | Headphones
 Audio                | Bluetooth Speaker
 Furniture            | Standing Desk
 Furniture            | Ergonomic Chair
 Garden               | (null)
(8 rows)
```

Every category appears, including Electronics and Garden, which have no products directly. Notice
that the Gift Card (no category) does **not** appear: it is on the non-preserved side.

`a RIGHT JOIN b` is exactly `b LEFT JOIN a`. Most teams **always write LEFT JOIN**, listing the table
whose rows must all appear first: queries read top-down as "start from X, attach Y". You will mainly
meet RIGHT JOIN in generated or legacy SQL.

---

## 6.8 FULL OUTER JOIN

🟡 **Important**

A **full join** keeps the unmatched rows from **both** sides. It is the tool for **comparing two
lists** or **reconciling two data sources**.

Which customers are subscribed to the newsletter, and which subscribers are not customers?

```sql
SELECT c.email AS customer_email, n.email AS subscriber_email
FROM customers c
FULL JOIN newsletter_subscribers n ON n.email = c.email
ORDER BY coalesce(c.email, n.email);
```

```text
   customer_email   |  subscriber_email
--------------------+--------------------
 asha@example.com   | asha@example.com
 ben@example.com    | (null)
 chen@example.com   | chen@example.com
 dina@example.com   | (null)
 eli@example.com    | eli@example.com
 fatima@example.com | (null)
 (null)             | guest1@example.com
 (null)             | guest2@example.com
(8 rows)
```

Classify each row with `CASE`:

```sql
SELECT coalesce(c.email, n.email) AS email,
       CASE
           WHEN c.id IS NULL    THEN 'subscriber only'
           WHEN n.email IS NULL THEN 'customer only'
           ELSE 'both'
       END AS status
FROM customers c
FULL JOIN newsletter_subscribers n ON n.email = c.email
ORDER BY 2, 1;
```

```text
       email        |     status
--------------------+-----------------
 asha@example.com   | both
 chen@example.com   | both
 eli@example.com    | both
 ben@example.com    | customer only
 dina@example.com   | customer only
 fatima@example.com | customer only
 guest1@example.com | subscriber only
 guest2@example.com | subscriber only
(8 rows)
```

Real uses: reconciling payments from Stripe against your orders table, comparing inventory counts
from two warehouses, diffing yesterday's import with today's, and checking a data migration (rows
only in the old system, only in the new, or in both but different).

---

## 6.9 CROSS JOIN

🟡 **Important**

A **cross join** pairs every row of one table with every row of the other (the **Cartesian
product**). There is no `ON` condition. 2 colors x 3 sizes = 6 rows:

```sql
SELECT c.name AS color, s.name AS size
FROM colors c
CROSS JOIN sizes s
ORDER BY c.name, s.sort_order;
```

```text
 color | size
-------+------
 Black | S
 Black | M
 Black | L
 White | S
 White | M
 White | L
(6 rows)
```

Useful for generating combinations (product variants, a schedule of every employee for every day),
and for building **complete grids** for reports, so that empty cells show 0 instead of disappearing.
`generate_series` produces the rows to cross with:

```sql
SELECT d::date AS day
FROM generate_series('2026-11-01'::date, '2026-11-05'::date, interval '1 day') AS d;
```

```text
    day
------------
 2026-11-01
 2026-11-02
 2026-11-03
 2026-11-04
 2026-11-05
(5 rows)
```

Chapter 7 uses this to build a daily revenue report that includes days with no sales.

> ⚠️ **Accidental cross joins.** With the old comma syntax, forgetting the condition silently
> multiplies tables: `SELECT count(*) FROM customers, products` returns **42** (6 x 7). With a million
> rows on each side you get a trillion-row result. Using explicit `JOIN ... ON` makes a forgotten
> condition a syntax error instead.

---

## 6.10 SELF JOIN

🟢 **Essential**

A **self join** joins a table to **itself**, using two different aliases. It is how you follow a
self-referencing foreign key (chapter 5.8).

"Who referred each customer?":

```sql
SELECT c.full_name AS customer, r.full_name AS referred_by
FROM customers c
LEFT JOIN customers r ON r.id = c.referred_by
ORDER BY c.id;
```

```text
  customer   | referred_by
-------------+-------------
 Asha Rao    | (null)
 Ben Carter  | Asha Rao
 Chen Li     | Asha Rao
 Dina Shah   | Ben Carter
 Eli Novak   | (null)
 Fatima Khan | (null)
(6 rows)
```

Read `c` as "the customer" and `r` as "the referrer". Good alias names (`child`/`parent`,
`employee`/`manager`) make self joins readable.

"Who referred the most people?":

```sql
SELECT r.full_name AS referrer, count(c.id) AS referrals
FROM customers r
JOIN customers c ON c.referred_by = r.id
GROUP BY r.id, r.full_name
ORDER BY referrals DESC;
```

```text
  referrer  | referrals
------------+-----------
 Asha Rao   |         2
 Ben Carter |         1
(2 rows)
```

Category with its parent:

```sql
SELECT child.name AS category, parent.name AS parent
FROM categories child
LEFT JOIN categories parent ON parent.id = child.parent_id
ORDER BY child.id;
```

```text
       category       |   parent
----------------------+-------------
 Electronics          | (null)
 Computer Accessories | Electronics
 Audio                | Electronics
 Furniture            | (null)
 Garden               | (null)
(5 rows)
```

A self join goes **one level** up per join. For trees of unknown depth (a category's full path),
use a recursive CTE (chapter 7).

**Pairs within one table** (customers in the same country):

```sql
SELECT a.full_name AS customer_a, b.full_name AS customer_b, a.country
FROM customers a
JOIN customers b ON a.country = b.country AND a.id < b.id;
```

```text
 customer_a | customer_b | country
------------+------------+---------
 Asha Rao   | Dina Shah  | India
(1 row)
```

`a.id < b.id` removes self-pairs (Asha, Asha) and mirrored duplicates (Dina, Asha).

---

## 6.11 Joining many tables

🟢 **Essential**

Real screens need data from 3, 5 or 10 tables. Each `JOIN` adds one table, connected by its own `ON`.
Follow the foreign keys like a path:

```mermaid
flowchart LR
    O["orders o"] -- "o.customer_id = c.id" --> C["customers c"]
    O -- "oi.order_id = o.id" --> OI["order_items oi"]
    OI -- "p.id = oi.product_id" --> P["products p"]
```

```sql
SELECT o.id AS order_id, c.full_name, p.name AS product,
       oi.quantity, oi.unit_price, oi.quantity * oi.unit_price AS line_total
FROM orders o
JOIN customers c    ON c.id = o.customer_id
JOIN order_items oi ON oi.order_id = o.id
JOIN products p     ON p.id = oi.product_id
WHERE o.status <> 'cancelled'
ORDER BY o.id, p.name;
```

```text
 order_id | full_name  |       product       | quantity | unit_price | line_total
----------+------------+---------------------+----------+------------+------------
        1 | Asha Rao   | Mechanical Keyboard |        1 |      89.99 |      89.99
        1 | Asha Rao   | Wireless Mouse      |        2 |      24.50 |      49.00
        2 | Asha Rao   | Headphones          |        1 |     129.00 |     129.00
        3 | Ben Carter | Standing Desk       |        1 |     449.00 |     449.00
        3 | Ben Carter | Wireless Mouse      |        1 |      24.50 |      24.50
        4 | Chen Li    | Wireless Mouse      |        2 |      24.50 |      49.00
        5 | Dina Shah  | Ergonomic Chair     |        1 |     329.00 |     329.00
        7 | Asha Rao   | Headphones          |        1 |     119.00 |     119.00
(8 rows)
```

The result has **one row per order item** (the most detailed table in the chain determines the
"grain" of the result). Order totals then come from grouping:

```sql
SELECT o.id, o.status, sum(oi.quantity * oi.unit_price) AS total
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id
ORDER BY o.id;
```

```text
 id |  status   | total
----+-----------+--------
  1 | delivered | 138.99
  2 | delivered | 129.00
  3 | shipped   | 473.50
  4 | delivered |  49.00
  5 | pending   | 329.00
  6 | cancelled |  89.99
  7 | shipped   | 119.00
(7 rows)
```

(`GROUP BY o.id` is enough to select `o.status`, because `id` is the primary key of `orders`.)

### ⚠️ The LEFT JOIN chain trap

Goal: revenue per category, **including categories with no sales**, **excluding cancelled orders**.
A natural first attempt:

```sql
SELECT coalesce(cat.name, '(uncategorized)') AS category,
       count(DISTINCT o.id) AS orders,
       coalesce(sum(oi.quantity), 0) AS units,
       coalesce(sum(oi.quantity * oi.unit_price), 0) AS revenue
FROM products p
LEFT JOIN categories cat ON cat.id = p.category_id
LEFT JOIN order_items oi ON oi.product_id = p.id
LEFT JOIN orders o       ON o.id = oi.order_id AND o.status <> 'cancelled'
GROUP BY cat.name
ORDER BY revenue DESC;
```

```text
       category       | orders | units | revenue
----------------------+--------+-------+---------
 Furniture            |      2 |     2 |  778.00
 Computer Accessories |      3 |     7 |  302.48
 Audio                |      2 |     2 |  248.00
 (uncategorized)      |      0 |     0 |       0
(4 rows)
```

**Computer Accessories is wrong.** Its revenue includes the keyboard from **cancelled order 6**. The
status condition in the last `ON` only decides whether an `orders` row is attached; when it is not,
the `order_items` row is **still there**, with `o.*` as NULL, and its quantity and price are summed.
The filter must remove the *item*, not just the order.

The fix: join `order_items` to `orders` **first**, as an inner join, and attach that combined result
with the LEFT JOIN. Parentheses control the order:

```sql
SELECT coalesce(cat.name, '(uncategorized)') AS category,
       count(DISTINCT o.id) AS orders,
       coalesce(sum(oi.quantity), 0) AS units,
       coalesce(sum(oi.quantity * oi.unit_price), 0) AS revenue
FROM products p
LEFT JOIN categories cat ON cat.id = p.category_id
LEFT JOIN (order_items oi
           JOIN orders o ON o.id = oi.order_id AND o.status <> 'cancelled')
       ON oi.product_id = p.id
GROUP BY cat.name
ORDER BY revenue DESC;
```

```text
       category       | orders | units | revenue
----------------------+--------+-------+---------
 Furniture            |      2 |     2 |  778.00
 Audio                |      2 |     2 |  248.00
 Computer Accessories |      3 |     6 |  212.49
 (uncategorized)      |      0 |     0 |       0
(4 rows)
```

Computer Accessories drops from 302.48 to 212.49 (= 302.48 - 89.99), and units from 7 to 6. Other ways
to write the same fix: aggregate the valid items in a subquery or CTE first (section 6.12, chapter 7),
or use `sum(...) FILTER (WHERE o.id IS NOT NULL)`.

> **Lesson:** in a chain of LEFT JOINs, a condition on a table in the middle of the chain does not
> filter the tables before it. Always sanity-check totals against a simpler query.

---

## 6.12 Joins and aggregation: the row-multiplication trap

🟢 **Essential** — this bug produces plausible-looking wrong numbers, so it often reaches production.

### The problem

"For each customer: number of orders and number of reviews." Joining both child tables in one query:

```sql
SELECT c.full_name, count(o.id) AS orders, count(r.id) AS reviews
FROM customers c
LEFT JOIN orders o  ON o.customer_id = c.id
LEFT JOIN reviews r ON r.customer_id = c.id
GROUP BY c.id
ORDER BY c.id;
```

```text
  full_name  | orders | reviews
-------------+--------+---------
 Asha Rao    |      9 |       9
 Ben Carter  |      2 |       2
 Chen Li     |      1 |       1
 Dina Shah   |      1 |       0
 Eli Novak   |      0 |       0
 Fatima Khan |      0 |       0
(6 rows)
```

Asha has 3 orders and 3 reviews, but the query says **9 and 9**. Ben has 1 review, but shows 2.

**Why:** orders and reviews are **independent** one-to-many relationships. Joining both produces
**every combination** of Asha's orders with Asha's reviews: 3 x 3 = 9 rows. Every aggregate over those
rows is multiplied.

```mermaid
flowchart LR
    A["Asha (1 row)"] --> B["x 3 orders = 3 rows"] --> C["x 3 reviews = 9 rows"]
    C --> D["count(o.id) = 9<br/>count(r.id) = 9<br/>sum(order totals) = 3x too high"]
```

`count(DISTINCT o.id)` fixes counts, but **not sums**: a sum over multiplied rows is still multiplied.
Here, order 1's item total is 138.99, but joined to Asha's 3 reviews it sums to 416.97:

```sql
SELECT o.id, sum(oi.quantity * oi.unit_price) AS items_total, count(r.id) AS joined_reviews
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
LEFT JOIN reviews r ON r.customer_id = o.customer_id
WHERE o.id = 1
GROUP BY o.id;
```

```text
 id | items_total | joined_reviews
----+-------------+----------------
  1 |      416.97 |              6
(1 row)
```

### The fixes

**Fix 1: aggregate each child separately, then join the results** (pre-aggregation):

```sql
SELECT c.full_name, coalesce(o.orders, 0) AS orders, coalesce(r.reviews, 0) AS reviews
FROM customers c
LEFT JOIN (SELECT customer_id, count(*) AS orders  FROM orders  GROUP BY customer_id) o ON o.customer_id = c.id
LEFT JOIN (SELECT customer_id, count(*) AS reviews FROM reviews GROUP BY customer_id) r ON r.customer_id = c.id
ORDER BY c.id;
```

```text
  full_name  | orders | reviews
-------------+--------+---------
 Asha Rao    |      3 |       3
 Ben Carter  |      2 |       1
 Chen Li     |      1 |       1
 Dina Shah   |      1 |       0
 Eli Novak   |      0 |       0
 Fatima Khan |      0 |       0
(6 rows)
```

Each subquery returns at most **one row per customer**, so joining them cannot multiply anything.

**Fix 2: correlated scalar subqueries** (one value per row, section 6.13):

```sql
SELECT c.full_name,
       (SELECT count(*) FROM orders o  WHERE o.customer_id = c.id) AS orders,
       (SELECT count(*) FROM reviews r WHERE r.customer_id = c.id) AS reviews
FROM customers c
ORDER BY c.id;
```

Same correct result. Very readable for a few values on a paginated list.

**Fix 3: `LATERAL`** (section 6.16) when you need several values from the same child table.

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Situation                          │ Safe?                         │
╞════════════════════════════════════╪═══════════════════════════════╡
│ Join a parent to ONE child table,  │ Yes                           │
│ then aggregate                     │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ Join a chain parent -> child ->    │ Yes for sums at the           │
│ grandchild, aggregate at the       │ grandchild level (e.g. order  │
│ parent                             │ -> items)                     │
├────────────────────────────────────┼───────────────────────────────┤
│ Join a parent to TWO OR MORE       │ No: rows multiply.            │
│ independent child tables, then     │ Pre-aggregate each child      │
│ aggregate                          │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ count(DISTINCT ...) as a fix       │ Only for counts, never for    │
│                                    │ sums or averages              │
└────────────────────────────────────┴───────────────────────────────┘
```

> **Habit:** before trusting an aggregate over a join, ask "what does **one row** of this join
> represent?" If the answer is "an order-review combination", the sums are wrong.

---

## 6.13 Subqueries

🟢 **Essential**

A **subquery** is a `SELECT` inside another statement, in parentheses. It is classified by **what it
returns** and **whether it depends on the outer query**.

```text
┌────────────────┬───────────────┬───────────────┬───────────────────┐
│ Kind           │ Returns       │ Where it is   │ Example           │
│                │               │ used          │                   │
╞════════════════╪═══════════════╪═══════════════╪═══════════════════╡
│ Scalar         │ Exactly one   │ Anywhere a    │ (SELECT           │
│ subquery       │ value (one    │ value is      │ avg(price) FROM   │
│                │ row, one      │ allowed:      │ products)         │
│                │ column)       │ SELECT,       │                   │
│                │               │ WHERE, ORDER  │                   │
│                │               │ BY            │                   │
├────────────────┼───────────────┼───────────────┼───────────────────┤
│ Row subquery   │ One row,      │ Row           │ (customer_id,     │
│                │ several       │ comparisons   │ status) = (SELECT │
│                │ columns       │               │ ...)              │
├────────────────┼───────────────┼───────────────┼───────────────────┤
│ Table subquery │ Any number of │ FROM, JOIN,   │ FROM (SELECT ...) │
│ / derived      │ rows and      │ IN, EXISTS    │ AS t              │
│ table          │ columns       │               │                   │
├────────────────┼───────────────┼───────────────┼───────────────────┤
│ Correlated     │ Depends on    │ SELECT list,  │ (SELECT count(*)  │
│ subquery       │ the current   │ WHERE,        │ FROM reviews r    │
│                │ outer row     │ LATERAL       │ WHERE             │
│                │               │               │ r.product_id =    │
│                │               │               │ p.id)             │
├────────────────┼───────────────┼───────────────┼───────────────────┤
│ Uncorrelated   │ Independent   │ Anywhere      │ (SELECT           │
│ subquery       │ of the outer  │               │ max(placed_at)    │
│                │ query         │               │ FROM orders)      │
└────────────────┴───────────────┴───────────────┴───────────────────┘
```

### Scalar subqueries

```sql
-- Products more expensive than the average product
SELECT name, price
FROM products
WHERE price > (SELECT avg(price) FROM products)
ORDER BY price DESC;
```

```text
      name       | price
-----------------+--------
 Standing Desk   | 449.00
 Ergonomic Chair | 329.00
(2 rows)
```

The average is computed once (it does not depend on the outer row). A scalar subquery must return
**at most one row**:

```sql
SELECT name FROM products WHERE price = (SELECT price FROM products WHERE category_id = 4);
```

```text
ERROR:  more than one row returned by a subquery used as an expression
```

If it returns **zero** rows, its value is NULL.

### Correlated subqueries

A **correlated** subquery refers to a column of the outer query, so it conceptually runs **once per
outer row**:

```sql
SELECT p.name, p.price,
       (SELECT count(*)               FROM reviews r WHERE r.product_id = p.id) AS review_count,
       (SELECT round(avg(rating), 1)  FROM reviews r WHERE r.product_id = p.id) AS avg_rating
FROM products p
ORDER BY p.id;
```

```text
        name         | price  | review_count | avg_rating
---------------------+--------+--------------+------------
 Mechanical Keyboard |  89.99 |            1 |        5.0
 Wireless Mouse      |  24.50 |            2 |        3.5
 Headphones          | 129.00 |            1 |        4.0
 Standing Desk       | 449.00 |            1 |        5.0
 Ergonomic Chair     | 329.00 |            0 |     (null)
 Gift Card           |  25.00 |            0 |     (null)
 Bluetooth Speaker   |  59.00 |            0 |     (null)
(7 rows)
```

"Products priced above **their own category's** average":

```sql
SELECT p.name, p.price, cat.name AS category
FROM products p
JOIN categories cat ON cat.id = p.category_id
WHERE p.price > (SELECT avg(p2.price) FROM products p2 WHERE p2.category_id = p.category_id)
ORDER BY p.id;
```

```text
        name         | price  |       category
---------------------+--------+----------------------
 Mechanical Keyboard |  89.99 | Computer Accessories
 Headphones          | 129.00 | Audio
 Standing Desk       | 449.00 | Furniture
(3 rows)
```

Performance: a correlated subquery in the `SELECT` list is fine when the outer query returns a page
of rows and the subquery uses an index (`reviews.product_id`). Over hundreds of thousands of outer
rows, a pre-aggregated join is usually faster. Window functions (chapter 7) solve "compared with my
group's average" in one pass.

### Derived tables: subqueries in FROM

A subquery in `FROM` acts as a temporary table. It **must have an alias**:

```sql
SELECT t.customer_id, t.lifetime_value
FROM (
    SELECT o.customer_id, sum(oi.quantity * oi.unit_price) AS lifetime_value
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status <> 'cancelled'
    GROUP BY o.customer_id
) AS t
WHERE t.lifetime_value > 200
ORDER BY t.lifetime_value DESC;
```

```text
 customer_id | lifetime_value
-------------+----------------
           2 |         473.50
           1 |         386.99
           4 |         329.00
(3 rows)
```

Derived tables let you **aggregate in two steps**, which is the only correct way to compute things
like "average order value":

```sql
-- Average ORDER value: total each order first, then average the totals
SELECT round(avg(order_total), 2) AS avg_order_value
FROM (
    SELECT o.id, sum(oi.quantity * oi.unit_price) AS order_total
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status <> 'cancelled'
    GROUP BY o.id
) AS per_order;
```

```text
 avg_order_value
-----------------
          206.42
(1 row)
```

Averaging directly over the join gives the average **line** value (154.81), a different and usually
wrong number for the business question. Chapter 7 shows the same two-step logic with CTEs, which are
easier to read.

---

## 6.14 EXISTS, NOT EXISTS, IN and NOT IN

🟢 **Essential**

Often you do not want data **from** the other table, only to know **whether matching rows exist**:

- **Semi-join**: "customers who **have** orders".
- **Anti-join**: "products that have **never** been ordered".

### EXISTS (semi-join)

```sql
SELECT c.full_name
FROM customers c
WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)
ORDER BY c.id;
```

```text
 full_name
------------
 Asha Rao
 Ben Carter
 Chen Li
 Dina Shah
(4 rows)
```

`EXISTS` is true as soon as the subquery finds **one** row; the selected value (`1`) is irrelevant.
Each customer appears **once**, however many orders they have. Compare with a plain join, which
repeats customers:

```sql
SELECT c.full_name FROM customers c JOIN orders o ON o.customer_id = c.id ORDER BY 1;
```

```text
 full_name
------------
 Asha Rao
 Asha Rao
 Asha Rao
 Ben Carter
 Ben Carter
 Chen Li
 Dina Shah
(7 rows)
```

Adding `DISTINCT` to the join "fixes" it, but `EXISTS` states the intent directly and lets PostgreSQL
stop at the first match.

### IN with a subquery

`IN (SELECT ...)` is another way to write a semi-join, and gives the same result:

```sql
SELECT c.full_name FROM customers c WHERE c.id IN (SELECT customer_id FROM orders) ORDER BY c.id;
```

PostgreSQL usually plans `EXISTS` and `IN (subquery)` identically. Use whichever reads better.

### NOT EXISTS (anti-join)

```sql
SELECT p.name
FROM products p
WHERE NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id)
ORDER BY p.id;
```

```text
       name
-------------------
 Gift Card
 Bluetooth Speaker
(2 rows)
```

### ⚠️ NOT IN with NULLs: the silent empty result

"Categories that have no products", written with `NOT IN`:

```sql
SELECT c.name FROM categories c
WHERE c.id NOT IN (SELECT category_id FROM products)
ORDER BY c.id;
```

```text
 name
------
(0 rows)
```

**Zero rows**, although Electronics and Garden clearly have no products. The subquery returns the
Gift Card's `category_id`, which is **NULL**. `x NOT IN (2, 3, 4, NULL)` means
`x <> 2 AND x <> 3 AND x <> 4 AND x <> NULL`, and `x <> NULL` is never true (chapter 2.6). One NULL
anywhere in the subquery empties the entire result, with no error.

`NOT EXISTS` handles NULLs correctly:

```sql
SELECT c.name FROM categories c
WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.category_id = c.id)
ORDER BY c.id;
```

```text
    name
-------------
 Electronics
 Garden
(2 rows)
```

(The earlier "never ordered" `NOT IN` happened to work only because `order_items.product_id` is
`NOT NULL`. Relying on that is fragile.)

```text
┌────────────────────────┬───────────────────┬───────────────────────┐
│ Pattern                │ NULL-safe?        │ Recommendation        │
╞════════════════════════╪═══════════════════╪═══════════════════════╡
│ EXISTS (subquery)      │ Yes               │ Preferred for         │
│                        │                   │ semi-joins            │
├────────────────────────┼───────────────────┼───────────────────────┤
│ IN (subquery)          │ Yes               │ Fine for semi-joins   │
├────────────────────────┼───────────────────┼───────────────────────┤
│ IN (literal list) / =  │ Yes               │ Fine for "one of      │
│ ANY(array)             │                   │ these values"         │
├────────────────────────┼───────────────────┼───────────────────────┤
│ NOT EXISTS (subquery)  │ Yes               │ Always use this for   │
│                        │                   │ anti-joins            │
├────────────────────────┼───────────────────┼───────────────────────┤
│ NOT IN (subquery)      │ No: one NULL      │ Avoid                 │
│                        │ returns 0 rows    │                       │
├────────────────────────┼───────────────────┼───────────────────────┤
│ LEFT JOIN ... WHERE    │ Yes               │ Equivalent to NOT     │
│ right.pk IS NULL       │                   │ EXISTS; fine          │
└────────────────────────┴───────────────────┴───────────────────────┘
```

### Combining semi- and anti-joins

"Customers who bought the Wireless Mouse but have not reviewed it" (a prompt-to-review email):

```sql
SELECT c.full_name
FROM customers c
WHERE EXISTS (
        SELECT 1
        FROM orders o
        JOIN order_items oi ON oi.order_id = o.id
        JOIN products p     ON p.id = oi.product_id
        WHERE o.customer_id = c.id AND p.sku = 'MS-002')
  AND NOT EXISTS (
        SELECT 1
        FROM reviews r
        JOIN products p ON p.id = r.product_id
        WHERE r.customer_id = c.id AND p.sku = 'MS-002')
ORDER BY c.id;
```

```text
 full_name
------------
 Ben Carter
(1 row)
```

Asha and Chen bought the mouse and reviewed it; Ben bought one and did not.

---

## 6.15 ANY, ALL and row comparisons

🟡 **Important**

### ANY and ALL

`x op ANY (subquery or array)` is true if the comparison holds for **at least one** value;
`x op ALL (...)` if it holds for **every** value.

```sql
-- More expensive than every Computer Accessory
SELECT name, price FROM products
WHERE price > ALL (SELECT price FROM products WHERE category_id = 2)
ORDER BY price;
```

```text
      name       | price
-----------------+--------
 Headphones      | 129.00
 Ergonomic Chair | 329.00
 Standing Desk   | 449.00
(3 rows)
```

`= ANY(array)` is how you pass a **list of IDs** from Node.js as **one** parameter:

```sql
SELECT name FROM products WHERE category_id = ANY (ARRAY[3, 4]) ORDER BY id;
```

```text
       name
-------------------
 Headphones
 Standing Desk
 Ergonomic Chair
 Bluetooth Speaker
(4 rows)
```

```ts
// One parameter, any number of IDs (no string-building of "IN (1, 2, 3)")
await pool.query('SELECT * FROM products WHERE id = ANY($1::bigint[])', [[3, 4, 7]]);
```

### Row comparisons

Compare several columns at once:

```sql
SELECT id, status FROM orders WHERE (customer_id, status) = (1, 'shipped');
```

```text
 id | status
----+---------
  7 | shipped
(1 row)
```

```sql
SELECT id FROM orders
WHERE (customer_id, status) IN (SELECT 2, 'shipped' UNION ALL SELECT 3, 'delivered')
ORDER BY id;
```

```text
 id
----
  3
  4
(2 rows)
```

You already used `(placed_at, id) < (x, y)` for keyset pagination in chapter 2.8.

---

## 6.16 LATERAL joins: "for each row, run this query"

🟡 **Important** — the cleanest answer to "top N per group" and "latest X per Y".

A normal subquery in `FROM` cannot see columns of the tables listed before it. **`LATERAL`** lifts
that restriction: the subquery runs **for each row** of the preceding table and can reference its
columns. Think of it as a `for` loop:

```text
for each customer c:
    run: SELECT ... FROM orders o WHERE o.customer_id = c.id ORDER BY placed_at DESC LIMIT 1
    attach its rows to c
```

### Latest order per customer

```sql
SELECT c.full_name, last_order.id AS order_id, last_order.placed_at
FROM customers c
LEFT JOIN LATERAL (
    SELECT o.id, o.placed_at
    FROM orders o
    WHERE o.customer_id = c.id
    ORDER BY o.placed_at DESC
    LIMIT 1
) AS last_order ON true
ORDER BY c.id;
```

```text
  full_name  | order_id |       placed_at
-------------+----------+------------------------
 Asha Rao    |        7 | 2026-11-18 13:00:00+00
 Ben Carter  |        6 | 2026-11-04 14:22:00+00
 Chen Li     |        4 | 2026-10-20 08:00:00+00
 Dina Shah   |        5 | 2026-11-25 20:10:00+00
 Eli Novak   |   (null) | (null)
 Fatima Khan |   (null) | (null)
(6 rows)
```

- `LEFT JOIN LATERAL (...) ON true` keeps customers for whom the subquery returns no rows. The real
  condition is inside the subquery, so the `ON` is just `true`.
- `CROSS JOIN LATERAL (...)` (or `JOIN LATERAL ... ON true`) drops them, like an inner join.

### Top N per group

The two most expensive products in each category:

```sql
SELECT cat.name AS category, top.name AS product, top.price
FROM categories cat
CROSS JOIN LATERAL (
    SELECT p.name, p.price
    FROM products p
    WHERE p.category_id = cat.id
    ORDER BY p.price DESC
    LIMIT 2
) AS top
ORDER BY cat.id, top.price DESC;
```

```text
       category       |       product       | price
----------------------+---------------------+--------
 Computer Accessories | Mechanical Keyboard |  89.99
 Computer Accessories | Wireless Mouse      |  24.50
 Audio                | Headphones          | 129.00
 Audio                | Bluetooth Speaker   |  59.00
 Furniture            | Standing Desk       | 449.00
 Furniture            | Ergonomic Chair     | 329.00
(6 rows)
```

Changing `LIMIT 2` to `LIMIT 3` is all it takes for "top 3". With an index on
`products (category_id, price DESC)`, each lateral subquery reads just a few index entries, which makes
this pattern very fast even on large tables.

### Several aggregates from one child table

```sql
SELECT c.full_name, s.orders, s.spent
FROM customers c
CROSS JOIN LATERAL (
    SELECT count(DISTINCT o.id) AS orders,
           coalesce(sum(oi.quantity * oi.unit_price), 0) AS spent
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.customer_id = c.id AND o.status <> 'cancelled'
) AS s
ORDER BY s.spent DESC, c.id;
```

```text
  full_name  | orders | spent
-------------+--------+--------
 Ben Carter  |      1 | 473.50
 Asha Rao    |      3 | 386.99
 Dina Shah   |      1 | 329.00
 Chen Li     |      1 |  49.00
 Eli Novak   |      0 |      0
 Fatima Khan |      0 |      0
(6 rows)
```

An aggregate without `GROUP BY` always returns exactly one row, so even customers without orders get a
row (0 orders, 0 spent), and `CROSS JOIN` loses nobody.

```text
┌───────────────────┬───────────────────┬────────────────────────────┐
│ "Latest / top N   │ Pros              │ Cons                       │
│ per group"        │                   │                            │
│ technique         │                   │                            │
╞═══════════════════╪═══════════════════╪════════════════════════════╡
│ LATERAL + ORDER   │ Any N; very fast  │ PostgreSQL-specific syntax │
│ BY + LIMIT        │ with the right    │ (also in SQL Server as     │
│                   │ index; can return │ CROSS APPLY)               │
│                   │ many columns      │                            │
├───────────────────┼───────────────────┼────────────────────────────┤
│ DISTINCT ON (ch   │ Shortest for N =  │ Only N = 1;                │
│ 02.9)             │ 1                 │ PostgreSQL-only            │
├───────────────────┼───────────────────┼────────────────────────────┤
│ Window function   │ Portable;         │ Computes ranks for all     │
│ row_number() (ch  │ flexible ranking  │ rows before filtering      │
│ 07)               │ and ties          │                            │
└───────────────────┴───────────────────┴────────────────────────────┘
```

---

## 6.17 Set operations: UNION, INTERSECT, EXCEPT

🟢 **Essential**

Joins combine tables **side by side** (more columns). Set operations combine query results **top to
bottom** (more rows).

```text
┌──────────────┬──────────────────────────┬──────────────────────────┐
│ Operation    │ Returns                  │ Duplicates               │
╞══════════════╪══════════════════════════╪══════════════════════════╡
│ A UNION B    │ Rows in A or B           │ Removed                  │
├──────────────┼──────────────────────────┼──────────────────────────┤
│ A UNION ALL  │ All rows of A followed   │ Kept (faster: no         │
│ B            │ by all rows of B         │ deduplication)           │
├──────────────┼──────────────────────────┼──────────────────────────┤
│ A INTERSECT  │ Rows in both A and B     │ Removed (INTERSECT ALL   │
│ B            │                          │ keeps them)              │
├──────────────┼──────────────────────────┼──────────────────────────┤
│ A EXCEPT B   │ Rows in A that are not   │ Removed (EXCEPT ALL      │
│              │ in B                     │ keeps them)              │
└──────────────┴──────────────────────────┴──────────────────────────┘
```

```sql
SELECT email FROM customers
UNION
SELECT email FROM newsletter_subscribers
ORDER BY email;
```

```text
       email
--------------------
 asha@example.com
 ben@example.com
 chen@example.com
 dina@example.com
 eli@example.com
 fatima@example.com
 guest1@example.com
 guest2@example.com
(8 rows)
```

8 distinct emails; `UNION ALL` would return 11 (the 3 shared emails twice).

```sql
SELECT email FROM customers INTERSECT SELECT email FROM newsletter_subscribers ORDER BY email;
```

```text
      email
------------------
 asha@example.com
 chen@example.com
 eli@example.com
(3 rows)
```

```sql
SELECT email FROM customers EXCEPT SELECT email FROM newsletter_subscribers ORDER BY email;
```

```text
       email
--------------------
 ben@example.com
 dina@example.com
 fatima@example.com
(3 rows)
```

`EXCEPT` is not symmetric: `subscribers EXCEPT customers` returns guest1 and guest2.

### Rules

- Each query must return the **same number of columns**, with **compatible types**, matched by
  **position** (not by name). Column names come from the first query.

```text
ERROR:  each UNION query must have the same number of columns
ERROR:  UNION types bigint and text cannot be matched
```

- `ORDER BY` and `LIMIT` at the end apply to the **whole** combined result. To sort or limit one part,
  wrap it in parentheses.
- Set operations compare whole rows and treat NULLs as equal to each other (unlike `=`).

### Use UNION ALL unless you need deduplication

`UNION` sorts or hashes the whole result to remove duplicates. If the parts cannot overlap (different
`kind` values), or duplicates are fine, `UNION ALL` is faster and states the intent.

### Real use: an activity feed from several tables

```sql
SELECT 'order' AS kind, o.id AS ref_id, c.full_name AS who, o.placed_at AS happened_at,
       'Placed order #' || o.id AS summary
FROM orders o JOIN customers c ON c.id = o.customer_id
UNION ALL
SELECT 'review', r.id, c.full_name, r.created_at,
       'Rated ' || p.name || ' ' || r.rating || '/5'
FROM reviews r JOIN customers c ON c.id = r.customer_id JOIN products p ON p.id = r.product_id
ORDER BY happened_at DESC
LIMIT 6;
```

```text
  kind  | ref_id |    who     |      happened_at       |         summary
--------+--------+------------+------------------------+--------------------------
 order  |      5 | Dina Shah  | 2026-11-25 20:10:00+00 | Placed order #5
 order  |      7 | Asha Rao   | 2026-11-18 13:00:00+00 | Placed order #7
 review |      5 | Ben Carter | 2026-11-08 08:30:00+00 | Rated Standing Desk 5/5
 order  |      6 | Ben Carter | 2026-11-04 14:22:00+00 | Placed order #6
 order  |      3 | Ben Carter | 2026-11-02 09:05:00+00 | Placed order #3
 review |      3 | Chen Li    | 2026-10-25 09:00:00+00 | Rated Wireless Mouse 3/5
(6 rows)
```

🍃 MongoDB's equivalent is `$unionWith` (MongoDB 4.4+).

```text
┌───────────────────────────────────┬────────────────────────────────┐
│ Question                          │ Tool                           │
╞═══════════════════════════════════╪════════════════════════════════╡
│ Combine rows from similar queries │ UNION ALL (or UNION to         │
│                                   │ deduplicate)                   │
├───────────────────────────────────┼────────────────────────────────┤
│ Which values appear in both       │ INTERSECT, or an inner join /  │
│ lists?                            │ EXISTS                         │
├───────────────────────────────────┼────────────────────────────────┤
│ Which values are in list A but    │ EXCEPT, or NOT EXISTS          │
│ not B?                            │                                │
├───────────────────────────────────┼────────────────────────────────┤
│ Show both lists side by side with │ FULL JOIN (6.8)                │
│ matches                           │                                │
└───────────────────────────────────┴────────────────────────────────┘
```

`EXCEPT` compares entire rows; `NOT EXISTS` lets you compare on some columns and return others, so it
is more flexible for application queries.

---

## 6.18 Nested JSON for APIs, and the N+1 problem

🟢 **Essential** — directly relevant to every Express or Next.js API you write.

### The N+1 problem

A typical ORM-style endpoint for "order list with items":

```ts
// 1 query for the orders...
const orders = await db.query('SELECT * FROM orders WHERE customer_id = $1', [customerId]);
// ...plus 1 query PER ORDER for its items
for (const order of orders.rows) {
  order.items = (await db.query('SELECT * FROM order_items WHERE order_id = $1', [order.id])).rows;
}
```

For 50 orders that is **51 queries**, each paying a network round trip (often 0.5-2 ms on the same
network, much more across regions). This is the **N+1 query problem**, the most common performance
problem in ORM-based applications. It is invisible with 3 test rows and painful with real data.

🍃 In MongoDB you embed items in the order document, so you rarely meet N+1 in this form. In
PostgreSQL the fix is to ask for **everything in one or two queries**.

### Fix 1: one query with JOIN (flat rows), grouped in JavaScript

```sql
SELECT o.id AS order_id, o.status, p.sku, oi.quantity, oi.unit_price
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
JOIN products p ON p.id = oi.product_id
WHERE o.customer_id = $1
ORDER BY o.id;
```

Then group rows by `order_id` in your code. One round trip, but order columns repeat on every item row.

### Fix 2: two queries, batched with ANY

```sql
SELECT * FROM orders WHERE customer_id = $1;
SELECT * FROM order_items WHERE order_id = ANY($1::bigint[]);    -- all IDs from the first query
```

Always 2 queries, regardless of N. This is what Prisma's `include` and DataLoader do under the hood.

### Fix 3: let PostgreSQL build the JSON

PostgreSQL can return the exact nested shape your front end needs:

```sql
SELECT jsonb_pretty(jsonb_build_object(
  'id',       o.id,
  'status',   o.status,
  'customer', jsonb_build_object('id', c.id, 'name', c.full_name),
  'items',    (SELECT jsonb_agg(jsonb_build_object('sku', p.sku, 'name', p.name,
                                                   'qty', oi.quantity, 'unitPrice', oi.unit_price)
                                ORDER BY p.sku)
               FROM order_items oi JOIN products p ON p.id = oi.product_id
               WHERE oi.order_id = o.id),
  'total',    (SELECT sum(oi.quantity * oi.unit_price) FROM order_items oi WHERE oi.order_id = o.id)
)) AS order_json
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.id = 3;
```

```text
              order_json
---------------------------------------
 {                                    +
     "id": 3,                         +
     "items": [                       +
         {                            +
             "qty": 1,                +
             "sku": "DK-004",         +
             "name": "Standing Desk", +
             "unitPrice": 449.00      +
         },                           +
         {                            +
             "qty": 1,                +
             "sku": "MS-002",         +
             "name": "Wireless Mouse",+
             "unitPrice": 24.50       +
         }                            +
     ],                               +
     "total": 473.50,                 +
     "status": "shipped",             +
     "customer": {                    +
         "id": 2,                     +
         "name": "Ben Carter"         +
     }                                +
 }
(1 row)
```

(`jsonb_pretty` is only for display; in your API select the `jsonb` value directly and the `pg`
driver parses it into a JavaScript object.)

```text
┌─────────────────┬─────────┬───────────────────┬────────────────────┐
│ Approach        │ Queries │ Pros              │ Cons               │
╞═════════════════╪═════════╪═══════════════════╪════════════════════╡
│ N+1 loop        │ 1 + N   │ Simple code       │ Slow; latency      │
│                 │         │                   │ grows with N       │
├─────────────────┼─────────┼───────────────────┼────────────────────┤
│ JOIN + group in │ 1       │ One round trip    │ Repeated parent    │
│ JS              │         │                   │ columns; grouping  │
│                 │         │                   │ code               │
├─────────────────┼─────────┼───────────────────┼────────────────────┤
│ Batched second  │ 2       │ Simple SQL; what  │ Two round trips    │
│ query (= ANY)   │         │ ORMs do           │                    │
├─────────────────┼─────────┼───────────────────┼────────────────────┤
│ JSON built in   │ 1       │ Exact response    │ More complex SQL;  │
│ SQL             │         │ shape; one round  │ harder to reuse    │
│                 │         │ trip              │                    │
└─────────────────┴─────────┴───────────────────┴────────────────────┘
```

All three fixes are good; the N+1 loop is the only wrong answer. Chapter 12 shows how to detect N+1
in logs, and chapter 13 shows these patterns in Express.

---

## 6.19 How PostgreSQL executes joins

🔵 **Optional** (until a join is slow; then essential — chapter 12)

SQL describes **what** to join. The planner picks **how**, using one of three algorithms:

```text
┌────────────┬──────────────────────────┬────────────────────────────┐
│ Algorithm  │ How it works             │ Good when                  │
╞════════════╪══════════════════════════╪════════════════════════════╡
│ Nested     │ For each row of the      │ One side is small, and the │
│ Loop       │ outer side, look up      │ other has an index on the  │
│            │ matching rows of the     │ join column (typical for   │
│            │ inner side (ideally via  │ "one order with its        │
│            │ an index)                │ items")                    │
├────────────┼──────────────────────────┼────────────────────────────┤
│ Hash Join  │ Build an in-memory hash  │ Larger joins on equality,  │
│            │ table from the smaller   │ no useful index            │
│            │ side, then scan the      │                            │
│            │ other side and probe it  │                            │
├────────────┼──────────────────────────┼────────────────────────────┤
│ Merge Join │ Sort both sides by the   │ Both sides large and       │
│            │ join key (or read them   │ already sorted, or         │
│            │ in index order), then    │ sortable cheaply           │
│            │ walk them together       │                            │
└────────────┴──────────────────────────┴────────────────────────────┘
```

`EXPLAIN` shows the chosen plan (chapter 12 explains it in depth):

```sql
EXPLAIN (COSTS OFF)
SELECT c.full_name, o.id FROM customers c JOIN orders o ON o.customer_id = c.id;
```

```text
             QUERY PLAN
-------------------------------------
 Hash Join
   Hash Cond: (o.customer_id = c.id)
   ->  Seq Scan on orders o
   ->  Hash
         ->  Seq Scan on customers c
(5 rows)
```

`NOT EXISTS` becomes a dedicated **anti join** node, which is why it is efficient:

```sql
EXPLAIN (COSTS OFF)
SELECT c.full_name FROM customers c WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id);
```

```text
             QUERY PLAN
-------------------------------------
 Hash Right Anti Join
   Hash Cond: (o.customer_id = c.id)
   ->  Seq Scan on orders o
   ->  Hash
         ->  Seq Scan on customers c
(5 rows)
```

On these tiny tables PostgreSQL scans everything (`Seq Scan`), which is the fastest option for a few
rows. On real tables, the **indexes on foreign key columns** (chapter 5.8) are what make nested-loop
joins fast. Three practical consequences:

- **Index your foreign keys**; joins on unindexed columns degrade badly as tables grow.
- **Join on columns of the same type** (`bigint = bigint`). Joining `bigint` to `text` forces a cast
  and prevents index use.
- **Filter early**: conditions in `WHERE` that reduce the rows of one side let the planner choose
  cheaper strategies. You do not need to reorder joins yourself; the planner does that for up to
  `join_collapse_limit` (8) tables.

---

## 6.20 Choosing the right tool

🟢 **Essential**

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Question                      │ Best tool                          │
╞═══════════════════════════════╪════════════════════════════════════╡
│ Rows with their required      │ INNER JOIN                         │
│ related row                   │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ All rows, with related data   │ LEFT JOIN                          │
│ if it exists                  │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ All rows from both sides      │ FULL JOIN                          │
│ (compare / reconcile two      │                                    │
│ lists)                        │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Every combination             │ CROSS JOIN (often with             │
│                               │ generate_series)                   │
├───────────────────────────────┼────────────────────────────────────┤
│ Follow a self-referencing key │ SELF JOIN                          │
│ one level                     │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Rows that HAVE a match (no    │ EXISTS / IN (subquery)             │
│ duplicates)                   │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Rows that have NO match       │ NOT EXISTS (never NOT IN with a    │
│                               │ subquery)                          │
├───────────────────────────────┼────────────────────────────────────┤
│ One value per row from        │ Correlated scalar subquery, or     │
│ another table                 │ LEFT JOIN + GROUP BY               │
├───────────────────────────────┼────────────────────────────────────┤
│ Counts / sums from two or     │ Pre-aggregated derived tables,     │
│ more child tables             │ scalar subqueries, or LATERAL      │
├───────────────────────────────┼────────────────────────────────────┤
│ Latest / top N per group      │ LATERAL + ORDER BY + LIMIT,        │
│                               │ DISTINCT ON (N = 1), or window     │
│                               │ functions (ch 07)                  │
├───────────────────────────────┼────────────────────────────────────┤
│ Aggregate of an aggregate     │ Derived table or CTE (ch 07)       │
│ (average order value)         │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Stack rows from several       │ UNION ALL                          │
│ queries                       │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Nested data for an API        │ JSON aggregation, or one batched   │
│                               │ query per level                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Filter by a list of IDs from  │ = ANY($1::bigint[])                │
│ the app                       │                                    │
└───────────────────────────────┴────────────────────────────────────┘
```

---

## Common mistakes

```text
┌──────────────────────┬────────────────┬────────────────────────────┐
│ Mistake              │ Symptom        │ Fix                        │
╞══════════════════════╪════════════════╪════════════════════════════╡
│ INNER JOIN on an     │ Rows silently  │ LEFT JOIN                  │
│ optional             │ missing        │                            │
│ relationship         │                │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ Right-table          │ LEFT JOIN      │ Move the condition into ON │
│ condition in WHERE   │ behaves like   │                            │
│ after a LEFT JOIN    │ INNER JOIN     │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ count(*) after a     │ 1 instead of 0 │ count(right_table.id)      │
│ LEFT JOIN            │ for rows with  │                            │
│                      │ no match       │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ Joining two          │ Counts and     │ Pre-aggregate each child;  │
│ independent child    │ sums           │ subqueries; LATERAL        │
│ tables, then summing │ multiplied     │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ Using                │ Sums still     │ Pre-aggregate              │
│ count(DISTINCT) to   │ wrong          │                            │
│ fix multiplied sums  │                │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ Filtering the middle │ Excluded rows  │ Inner-join the inner       │
│ of a LEFT JOIN chain │ still counted  │ tables first (parentheses) │
│ in ON                │ downstream     │ or pre-aggregate           │
├──────────────────────┼────────────────┼────────────────────────────┤
│ NOT IN (subquery)    │ Empty result,  │ NOT EXISTS                 │
│ with a nullable      │ no error       │                            │
│ column               │                │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ DISTINCT to hide     │ Slow; often    │ EXISTS for "has any"; fix  │
│ duplicates from a    │ hides a wrong  │ the join grain             │
│ join                 │ join           │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ Unqualified column   │ Ambiguity      │ Prefix every column with   │
│ names in joins       │ errors when    │ its alias                  │
│                      │ schemas change │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ NATURAL JOIN or      │ Wrong or       │ Explicit JOIN ... ON       │
│ comma joins          │ exploding      │                            │
│                      │ results when   │                            │
│                      │ columns change │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ Averaging over a     │ Wrong KPI      │ Aggregate in two steps     │
│ join (avg of lines   │                │                            │
│ instead of orders)   │                │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ N+1 queries from a   │ Slow pages     │ JOIN, batched = ANY, or    │
│ loop                 │ under real     │ JSON aggregation           │
│                      │ data           │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ Joining columns of   │ Index not      │ Same types on both sides   │
│ different types      │ used; casts    │ of every FK                │
│                      │ everywhere     │                            │
├──────────────────────┼────────────────┼────────────────────────────┤
│ Scalar subquery      │ more than one  │ Add a condition,           │
│ returning several    │ row returned   │ aggregate, or LIMIT 1 with │
│ rows                 │ by a subquery  │ ORDER BY                   │
└──────────────────────┴────────────────┴────────────────────────────┘
```

---

## Best practices

1. **Start from the table whose rows must all appear**, then `LEFT JOIN` the rest; avoid `RIGHT JOIN`.
2. **Always qualify columns** with short, meaningful aliases (`o`, `oi`, `c`, `parent`, `child`).
3. **Use explicit `JOIN ... ON`**; never `NATURAL JOIN` or comma joins.
4. **Know the grain**: say aloud what one row of your join represents before aggregating.
5. **Pre-aggregate** child tables before joining them to a parent when you need several aggregates.
6. **Put right-side conditions of outer joins in `ON`**; preserved-side conditions in `WHERE`.
7. **Use `EXISTS` / `NOT EXISTS`** for "has / has no related rows"; never `NOT IN (subquery)`.
8. **Use `LATERAL` with an index** for top-N-per-group.
9. **Prefer `UNION ALL`** unless you need duplicates removed.
10. **Avoid N+1**: fetch related data with joins, `= ANY($1)` batches, or JSON aggregation.
11. **Index every foreign key** and join on identical types.
12. **Sanity-check totals** of complex joins against a simple query (for example, total revenue).

---

## Key takeaways

- A join matches rows from two tables; the join type decides what happens to rows **without** a match.
- **INNER** keeps matches only; **LEFT** keeps all left rows; **RIGHT** all right rows; **FULL** both;
  **CROSS** pairs everything.
- In SQL every match is a **row**; one-to-many joins repeat the parent row (unlike `$lookup` arrays).
- In outer joins, **ON** decides what matches, **WHERE** filters the result: a right-side condition in
  WHERE turns a LEFT JOIN into an INNER JOIN.
- After a LEFT JOIN, `count(right.id)`, not `count(*)`.
- Joining a parent to two independent child tables **multiplies rows**; pre-aggregate each child.
- In a LEFT JOIN chain, a condition on a middle table does not remove the rows before it; group the
  inner joins with parentheses or pre-aggregate.
- Subqueries can return a value, a row or a table; correlated subqueries run per outer row.
- `EXISTS` / `NOT EXISTS` express semi- and anti-joins; **`NOT IN` returns nothing if the subquery
  contains a NULL**.
- `LATERAL` runs a subquery per row: the cleanest "latest / top N per group".
- `UNION` deduplicates, `UNION ALL` does not; `INTERSECT` and `EXCEPT` compare whole rows.
- Avoid N+1: one join, a batched `= ANY($1)` query, or JSON built in SQL.
- PostgreSQL chooses nested loop, hash or merge joins; indexes on foreign keys make joins scale.

---

## Practical exercise

Use the shop database ([sql/06-shop.sql](sql/06-shop.sql)). Write one query for each task, and before
running it, predict the number of rows.

1. Every product with its category and its **parent** category (show `-` when missing).
2. Customers who bought a **Furniture** product in an order that was not cancelled. Each customer once.
3. Products that have **never been reviewed**, with the number of units sold (0 if never sold).
4. Orders from customers in **India**: order id, customer name, status, number of line items, total.
5. For customers in India: number of orders and number of reviews, **without row multiplication**.
6. For **every** customer: the most expensive single item they bought (non-cancelled), or NULL.
7. A list of emails to contact: subscribers who are not customers (`'invite to shop'`) and customers who
   are not subscribed (`'invite to newsletter'`), in one result.
8. Referral pairs (referrer, referred) where **both** people have placed at least one order.

<details>
<summary><strong>Show solutions</strong></summary>

**1.** Two LEFT JOINs, the second a self join on categories.

```sql
SELECT p.name AS product,
       coalesce(cat.name, '-')    AS category,
       coalesce(parent.name, '-') AS parent_category
FROM products p
LEFT JOIN categories cat    ON cat.id = p.category_id
LEFT JOIN categories parent ON parent.id = cat.parent_id
ORDER BY p.id;
```

```text
       product       |       category       | parent_category
---------------------+----------------------+-----------------
 Mechanical Keyboard | Computer Accessories | Electronics
 Wireless Mouse      | Computer Accessories | Electronics
 Headphones          | Audio                | Electronics
 Standing Desk       | Furniture            | -
 Ergonomic Chair     | Furniture            | -
 Gift Card           | -                    | -
 Bluetooth Speaker   | Audio                | Electronics
(7 rows)
```

**2.** A semi-join with `EXISTS`, so each customer appears once.

```sql
SELECT c.full_name
FROM customers c
WHERE EXISTS (
    SELECT 1
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p     ON p.id = oi.product_id
    JOIN categories cat ON cat.id = p.category_id
    WHERE o.customer_id = c.id
      AND cat.name = 'Furniture'
      AND o.status <> 'cancelled')
ORDER BY c.id;
```

```text
 full_name
------------
 Ben Carter
 Dina Shah
(2 rows)
```

**3.** Anti-join for "never reviewed", LEFT JOIN for sales.

```sql
SELECT p.name, coalesce(sum(oi.quantity), 0) AS units_sold
FROM products p
LEFT JOIN order_items oi ON oi.product_id = p.id
WHERE NOT EXISTS (SELECT 1 FROM reviews r WHERE r.product_id = p.id)
GROUP BY p.id, p.name
ORDER BY p.id;
```

```text
       name        | units_sold
-------------------+------------
 Ergonomic Chair   |          1
 Gift Card         |          0
 Bluetooth Speaker |          0
(3 rows)
```

**4.** Inner joins (every order has a customer and at least one item), grouped per order.

```sql
SELECT o.id, c.full_name, o.status, count(*) AS items, sum(oi.quantity * oi.unit_price) AS total
FROM orders o
JOIN customers c    ON c.id = o.customer_id
JOIN order_items oi ON oi.order_id = o.id
WHERE c.country = 'India'
GROUP BY o.id, c.full_name, o.status
ORDER BY o.id;
```

```text
 id | full_name |  status   | items | total
----+-----------+-----------+-------+--------
  1 | Asha Rao  | delivered |     2 | 138.99
  2 | Asha Rao  | delivered |     1 | 129.00
  5 | Dina Shah | pending   |     1 | 329.00
  7 | Asha Rao  | shipped   |     1 | 119.00
(4 rows)
```

Here `count(*)` is correct: it is an inner join, and each row is one line item.

**5.** Two independent child tables: one scalar subquery each.

```sql
SELECT c.full_name,
       (SELECT count(*) FROM orders o  WHERE o.customer_id = c.id) AS orders,
       (SELECT count(*) FROM reviews r WHERE r.customer_id = c.id) AS reviews
FROM customers c
WHERE c.country = 'India'
ORDER BY c.id;
```

```text
 full_name | orders | reviews
-----------+--------+---------
 Asha Rao  |      3 |       3
 Dina Shah |      1 |       0
(2 rows)
```

Joining both tables directly would report 9 and 9 for Asha (section 6.12).

**6.** `LEFT JOIN LATERAL` with `ORDER BY ... LIMIT 1`, so customers without purchases stay in the list.

```sql
SELECT c.full_name, top.name AS product, top.unit_price
FROM customers c
LEFT JOIN LATERAL (
    SELECT p.name, oi.unit_price
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    JOIN products p     ON p.id = oi.product_id
    WHERE o.customer_id = c.id AND o.status <> 'cancelled'
    ORDER BY oi.unit_price DESC
    LIMIT 1
) AS top ON true
ORDER BY c.id;
```

```text
  full_name  |     product     | unit_price
-------------+-----------------+------------
 Asha Rao    | Headphones      |     129.00
 Ben Carter  | Standing Desk   |     449.00
 Chen Li     | Wireless Mouse  |      24.50
 Dina Shah   | Ergonomic Chair |     329.00
 Eli Novak   | (null)          |     (null)
 Fatima Khan | (null)          |     (null)
(6 rows)
```

**7.** Two `EXCEPT` queries combined with `UNION ALL` (the parentheses keep each `EXCEPT` separate).

```sql
(SELECT email, 'invite to shop' AS action FROM newsletter_subscribers
 EXCEPT
 SELECT email, 'invite to shop' FROM customers)
UNION ALL
(SELECT email, 'invite to newsletter' FROM customers
 EXCEPT
 SELECT email, 'invite to newsletter' FROM newsletter_subscribers)
ORDER BY action, email;
```

```text
       email        |        action
--------------------+----------------------
 ben@example.com    | invite to newsletter
 dina@example.com   | invite to newsletter
 fatima@example.com | invite to newsletter
 guest1@example.com | invite to shop
 guest2@example.com | invite to shop
(5 rows)
```

A `FULL JOIN` with the `CASE` from section 6.8, filtered to `WHERE c.id IS NULL OR n.email IS NULL`,
is an equally good answer.

**8.** A self join for the pairs, two `EXISTS` for the conditions.

```sql
SELECT r.full_name AS referrer, c.full_name AS referred
FROM customers c
JOIN customers r ON r.id = c.referred_by
WHERE EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)
  AND EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = r.id)
ORDER BY r.id, c.id;
```

```text
  referrer  |  referred
------------+------------
 Asha Rao   | Ben Carter
 Asha Rao   | Chen Li
 Ben Carter | Dina Shah
(3 rows)
```

</details>

**Stretch goal:** write the category revenue report from section 6.11 a third way, using a derived
table that totals non-cancelled items per product first, then joins it to products and categories.
Check that it gives exactly the corrected numbers (Computer Accessories = 212.49).

---

## Related files

- Previous: [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md)
- Next: [07-CTEs-and-Window-Functions.md](07-CTEs-and-Window-Functions.md)
- NULL logic behind the NOT IN trap: [02-SQL-Essentials.md § 2.6](02-SQL-Essentials.md#26-null-handling)
- Indexes for joins and LATERAL: [08-Indexes.md](08-Indexes.md)
- EXPLAIN in depth: [12-Query-Optimization.md](12-Query-Optimization.md)
- JSONB functions for API responses: [10-JSON-and-JSONB.md](10-JSON-and-JSONB.md)
- Avoiding N+1 in Express, Prisma and Drizzle: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md), [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)

**Sources**

- Joined tables, LATERAL — <https://www.postgresql.org/docs/17/queries-table-expressions.html>
- Subquery expressions (EXISTS, IN, NOT IN, ANY, ALL) — <https://www.postgresql.org/docs/17/functions-subquery.html>
- Row and array comparisons — <https://www.postgresql.org/docs/17/functions-comparisons.html>
- Combining queries (UNION, INTERSECT, EXCEPT) — <https://www.postgresql.org/docs/17/queries-union.html>
- JSON functions (jsonb_build_object, jsonb_agg) — <https://www.postgresql.org/docs/17/functions-json.html>
- Planner and join strategies — <https://www.postgresql.org/docs/17/planner-optimizer.html>
- Controlling the planner with explicit JOIN clauses (join_collapse_limit) — <https://www.postgresql.org/docs/17/explicit-joins.html>
- MongoDB `$lookup` and `$unionWith`, for comparison — <https://www.mongodb.com/docs/manual/reference/operator/aggregation/lookup/>
