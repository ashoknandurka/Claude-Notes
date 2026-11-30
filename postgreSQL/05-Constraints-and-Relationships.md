# Chapter 5 — Constraints and Relationships

> **Goal of this chapter:** master every tool PostgreSQL gives you to keep data correct:
> `NOT NULL`, `DEFAULT`, `PRIMARY KEY`, `UNIQUE`, `CHECK`, `FOREIGN KEY` with all its delete and
> update actions, exclusion constraints and deferrable constraints. Then learn to name constraints,
> turn their errors into clean API responses in Node.js, add them safely to tables that already
> contain (dirty) data, and implement each kind of relationship (1:1, 1:N, N:M, self-referencing)
> correctly.
>
> **Prerequisites:** [03-Data-Types.md](03-Data-Types.md), [04-Database-Design.md](04-Database-Design.md).
> **Next:** [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md)

---

## Table of contents

- [5.1 What constraints are, and why the database should enforce them](#51-what-constraints-are-and-why-the-database-should-enforce-them)
- [5.2 The constraint toolbox at a glance](#52-the-constraint-toolbox-at-a-glance)
- [5.3 NOT NULL](#53-not-null)
- [5.4 DEFAULT](#54-default)
- [5.5 PRIMARY KEY](#55-primary-key)
- [5.6 UNIQUE](#56-unique)
- [5.7 CHECK](#57-check)
- [5.8 FOREIGN KEY](#58-foreign-key)
- [5.9 ON DELETE and ON UPDATE actions](#59-on-delete-and-on-update-actions)
- [5.10 EXCLUDE constraints](#510-exclude-constraints)
- [5.11 Deferrable constraints](#511-deferrable-constraints)
- [5.12 Naming constraints and handling their errors in Node.js](#512-naming-constraints-and-handling-their-errors-in-nodejs)
- [5.13 Adding constraints to existing tables safely](#513-adding-constraints-to-existing-tables-safely)
- [5.14 Inspecting, renaming and dropping constraints](#514-inspecting-renaming-and-dropping-constraints)
- [5.15 Relationships in depth](#515-relationships-in-depth)
- [5.16 Database constraints vs application validation](#516-database-constraints-vs-application-validation)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

> **Try it yourself:** `CREATE DATABASE constraints_demo;` then `\c constraints_demo`, and run
> `\pset null '(null)'`. Each section creates its own small tables.

---

## 5.1 What constraints are, and why the database should enforce them

🟢 **Essential**

A **constraint** is a rule attached to a table that PostgreSQL checks on **every** `INSERT`,
`UPDATE` and `DELETE`. If a change would break the rule, the whole statement fails and nothing is
written.

```mermaid
flowchart LR
    A["INSERT / UPDATE / DELETE<br/>from any client"] --> B{"All constraints<br/>satisfied?"}
    B -- "Yes" --> C["Change is written"]
    B -- "No" --> D["Statement fails with an error<br/>(SQLSTATE 23xxx)<br/>nothing is written"]
```

### Why not just validate in the application?

🍃 With MongoDB, validation usually lives in Mongoose schemas or in API code (Zod, Joi). That only
protects the writes that go **through that code**. In real systems, data is also written by:

- a second service, a background worker or a cron job,
- a migration or a one-off data-fix script,
- an admin running SQL by hand,
- a bulk import from a CSV,
- a new endpoint whose developer forgot one validation rule,
- **two concurrent requests** that each pass the app's check at the same moment.

Only the database sees **every** write, and only the database can check rules like "email is
unique" or "this customer exists" **atomically**, without race conditions.

```text
┌──────────────────┬──────────────────┬──────────────────────────────┐
│ Rule             │ Can application  │ Why not                      │
│                  │ code guarantee   │                              │
│                  │ it?              │                              │
╞══════════════════╪══════════════════╪══════════════════════════════╡
│ Email is unique  │ No               │ Two sign-ups with the same   │
│                  │                  │ email at the same moment     │
│                  │                  │ both pass a                  │
│                  │                  │ SELECT-then-INSERT check     │
├──────────────────┼──────────────────┼──────────────────────────────┤
│ An order's       │ No               │ The customer can be deleted  │
│ customer exists  │                  │ between the check and the    │
│                  │                  │ insert                       │
├──────────────────┼──────────────────┼──────────────────────────────┤
│ Stock never goes │ No               │ Two purchases read stock = 1 │
│ negative         │                  │ at the same time             │
├──────────────────┼──────────────────┼──────────────────────────────┤
│ A room is never  │ No               │ Same race condition          │
│ double-booked    │                  │                              │
├──────────────────┼──────────────────┼──────────────────────────────┤
│ Price is         │ Only for code    │ Scripts, imports and other   │
│ positive         │ paths that       │ services skip it             │
│                  │ remember to      │                              │
│                  │ check            │                              │
└──────────────────┴──────────────────┴──────────────────────────────┘
```

**Rule:** validate in the application for **friendly error messages**; enforce in the database for
**correctness**. Section 5.16 shows how the two work together.

---

## 5.2 The constraint toolbox at a glance

🟢 **Essential**

```text
┌───────────────┬──────────────┬─────────────┬───────────────────────┐
│ Constraint    │ Guarantees   │ Example     │ Error SQLSTATE        │
╞═══════════════╪══════════════╪═════════════╪═══════════════════════╡
│ NOT NULL      │ A value is   │ email text  │ 23502                 │
│               │ always       │ NOT NULL    │ not_null_violation    │
│               │ present      │             │                       │
├───────────────┼──────────────┼─────────────┼───────────────────────┤
│ DEFAULT (not  │ A value is   │ status text │ -                     │
│ a constraint, │ filled in    │ DEFAULT     │                       │
│ but related)  │ when none is │ 'active'    │                       │
│               │ given        │             │                       │
├───────────────┼──────────────┼─────────────┼───────────────────────┤
│ PRIMARY KEY   │ Unique + not │ id bigint   │ 23505                 │
│               │ null;        │ PRIMARY KEY │ unique_violation      │
│               │ identifies   │             │                       │
│               │ each row     │             │                       │
├───────────────┼──────────────┼─────────────┼───────────────────────┤
│ UNIQUE        │ No two rows  │ email text  │ 23505                 │
│               │ share the    │ UNIQUE      │ unique_violation      │
│               │ value(s)     │             │                       │
├───────────────┼──────────────┼─────────────┼───────────────────────┤
│ CHECK         │ A boolean    │ CHECK       │ 23514 check_violation │
│               │ condition    │ (price >=   │                       │
│               │ holds for    │ 0)          │                       │
│               │ each row     │             │                       │
├───────────────┼──────────────┼─────────────┼───────────────────────┤
│ FOREIGN KEY   │ The          │ REFERENCES  │ 23503                 │
│               │ referenced   │ users(id)   │ foreign_key_violation │
│               │ row exists   │             │                       │
├───────────────┼──────────────┼─────────────┼───────────────────────┤
│ EXCLUDE       │ No two rows  │ EXCLUDE     │ 23P01                 │
│               │ conflict by  │ USING gist  │ exclusion_violation   │
│               │ a custom     │ (room WITH  │                       │
│               │ operator     │ =, during   │                       │
│               │ (e.g.        │ WITH &&)    │                       │
│               │ overlap)     │             │                       │
└───────────────┴──────────────┴─────────────┴───────────────────────┘
```

Constraints can be written in two places:

```sql
CREATE TABLE example (
    price numeric NOT NULL CHECK (price >= 0),          -- column constraint: one column
    sale  numeric,
    CONSTRAINT example_sale_below_price
        CHECK (sale < price)                            -- table constraint: may use several columns
);
```

Both are identical in effect. Table constraints are required when a rule involves **several
columns** (composite keys, cross-column checks).

---

## 5.3 NOT NULL

🟢 **Essential**

`NOT NULL` means "this column must always have a value".

```sql
CREATE TABLE customers (
    id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email  text NOT NULL,
    phone  text                -- nullable: "no phone" is a real state
);
```

### Deciding NULL vs NOT NULL

Ask: **"Is 'unknown' or 'not applicable' a real, meaningful state for this column?"**

```text
┌─────────────────────┬─────────────────┬────────────────────────────┐
│ Column              │ Decision        │ Reason                     │
╞═════════════════════╪═════════════════╪════════════════════════════╡
│ users.email         │ NOT NULL        │ Every user must be         │
│                     │                 │ reachable                  │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ users.phone         │ NULL allowed    │ Many users have no phone   │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ orders.customer_id  │ NOT NULL        │ An order without a         │
│                     │                 │ customer is meaningless    │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ tasks.assignee_id   │ NULL allowed    │ Unassigned is a real state │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ tasks.completed_at  │ NULL allowed    │ NULL means "not completed  │
│                     │                 │ yet"                       │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ products.is_active  │ NOT NULL (with  │ Three-valued booleans      │
│                     │ DEFAULT)        │ cause bugs (ch 03)         │
├─────────────────────┼─────────────────┼────────────────────────────┤
│ orders.total        │ NOT NULL        │ Zero is a valid total;     │
│                     │                 │ unknown is not             │
└─────────────────────┴─────────────────┴────────────────────────────┘
```

Make columns `NOT NULL` **by default**, and allow NULL only when you can explain what NULL means.
Every nullable column forces every query to think about three-valued logic (chapter 2.6).

### Adding NOT NULL to an existing column

```sql
INSERT INTO customers (email, phone) VALUES ('asha@example.com', '+91-1');
ALTER TABLE customers ADD COLUMN country text;               -- existing rows get NULL
ALTER TABLE customers ALTER COLUMN country SET NOT NULL;
```

```text
ERROR:  column "country" of relation "customers" contains null values
```

PostgreSQL checks existing rows first. Fix the data, then add the constraint:

```sql
UPDATE customers SET country = 'IN' WHERE country IS NULL;    -- backfill
ALTER TABLE customers ALTER COLUMN country SET NOT NULL;     -- now succeeds
ALTER TABLE customers ALTER COLUMN phone DROP NOT NULL;      -- the reverse (a no-op here)
```

On a large table, `SET NOT NULL` scans every row while holding a lock that blocks all access.
Section 5.13 shows the low-lock technique, and PostgreSQL 18's `NOT NULL ... NOT VALID`.

---

## 5.4 DEFAULT

🟢 **Essential**

A **default** is the value used when an `INSERT` does not supply the column.

```sql
CREATE TABLE d (
    id      int,
    status  text NOT NULL DEFAULT 'new',
    note    text DEFAULT NULL           -- the implicit default for every column
);

INSERT INTO d (id) VALUES (2);                       -- status omitted -> 'new'
INSERT INTO d VALUES (3, DEFAULT, DEFAULT);          -- explicit DEFAULT keyword
INSERT INTO d (id, status) VALUES (1, NULL);         -- explicit NULL is NOT replaced by the default
```

```text
ERROR:  null value in column "status" of relation "d" violates not-null constraint
DETAIL:  Failing row contains (1, null, null).
```

```sql
SELECT * FROM d;
```

```text
 id | status |  note
----+--------+--------
  2 | new    | (null)
  3 | new    | (null)
(2 rows)
```

⚠️ **An explicit `NULL` does not trigger the default.** This bites Node.js code that builds inserts
from objects: `{ status: undefined }` serialized as `NULL` overrides the default. Either omit the
column, or send the keyword `DEFAULT` (ORMs do this for you).

Common defaults:

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Default               │ Use                                        │
╞═══════════════════════╪════════════════════════════════════════════╡
│ now()                 │ created_at, updated_at (insert time only;  │
│                       │ DEFAULT does not fire on UPDATE)           │
├───────────────────────┼────────────────────────────────────────────┤
│ gen_random_uuid()     │ Public IDs                                 │
├───────────────────────┼────────────────────────────────────────────┤
│ false / true          │ Boolean flags                              │
├───────────────────────┼────────────────────────────────────────────┤
│ 0                     │ Counters, quantities                       │
├───────────────────────┼────────────────────────────────────────────┤
│ '{}' / '[]'           │ Empty jsonb object/array, empty text[]     │
├───────────────────────┼────────────────────────────────────────────┤
│ current_date          │ Dates such as issued_on                    │
├───────────────────────┼────────────────────────────────────────────┤
│ GENERATED ... AS      │ Auto-numbered keys (technically not a      │
│ IDENTITY              │ DEFAULT, but similar)                      │
└───────────────────────┴────────────────────────────────────────────┘
```

Changing a default (`ALTER COLUMN ... SET DEFAULT`) only affects **future** inserts. Adding a column
with a constant default (`ADD COLUMN x int NOT NULL DEFAULT 0`) is instant even on huge tables
(PostgreSQL 11+): existing rows read the stored default without being rewritten.

---

## 5.5 PRIMARY KEY

🟢 **Essential**

A **primary key** uniquely identifies each row. It is equivalent to `UNIQUE` + `NOT NULL`, and
PostgreSQL automatically creates a unique B-tree index for it (named `tablename_pkey`).

```sql
CREATE TABLE pk_demo (code text PRIMARY KEY);
INSERT INTO pk_demo VALUES (NULL);
```

```text
ERROR:  null value in column "code" of relation "pk_demo" violates not-null constraint
DETAIL:  Failing row contains (null).
```

A table can have **only one** primary key:

```sql
CREATE TABLE two_pk (a int PRIMARY KEY, b int PRIMARY KEY);
```

```text
ERROR:  multiple primary keys for table "two_pk" are not allowed
```

### Single-column vs composite primary keys

```sql
-- Entity table: surrogate key (chapter 4.4)
CREATE TABLE users (
    id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email  text NOT NULL UNIQUE
);

-- Pure join table: the pair is the identity
CREATE TABLE memberships (
    organization_id  bigint NOT NULL REFERENCES organizations(id),
    user_id          bigint NOT NULL REFERENCES users(id),
    role             text   NOT NULL,
    PRIMARY KEY (organization_id, user_id)          -- table constraint: several columns
);
```

The order of columns in a composite key matters for its index: `(organization_id, user_id)` is fast
for "members of organization X" but not for "organizations of user Y". Add a separate index on
`user_id` for the reverse direction (chapter 8).

**Every table should have a primary key.** Without one, you cannot reliably update or delete one
specific row, logical replication cannot replicate updates, and most ORMs refuse to work with the
table.

---

## 5.6 UNIQUE

🟢 **Essential**

`UNIQUE` guarantees that no two rows have the same value (or the same combination of values). Like
a primary key, it creates a unique index automatically.

### Composite uniqueness

The **combination** must be unique, not each column:

```sql
CREATE TABLE seats (
    event_id   int,
    row_label  text,
    seat_no    int,
    UNIQUE (event_id, row_label, seat_no)
);

INSERT INTO seats VALUES (1, 'A', 1), (1, 'A', 2), (2, 'A', 1);   -- all fine
INSERT INTO seats VALUES (1, 'A', 1);
```

```text
ERROR:  duplicate key value violates unique constraint "seats_event_id_row_label_seat_no_key"
DETAIL:  Key (event_id, row_label, seat_no)=(1, A, 1) already exists.
```

Scoped uniqueness like this is everywhere: project names unique **per organization**, slugs unique
**per blog**, SKUs unique **per store**.

### ⚠️ UNIQUE allows many NULLs

Because `NULL = NULL` is not true (chapter 2.6), PostgreSQL treats NULLs as **distinct**:

```sql
CREATE TABLE u (id int, email text UNIQUE);
INSERT INTO u VALUES (1, NULL), (2, NULL), (3, 'a@x.com');   -- succeeds: two NULL emails
```

This is usually what you want (many users without a phone number). If you need "at most one NULL",
PostgreSQL 15+ offers `NULLS NOT DISTINCT`:

```sql
CREATE TABLE u2 (id int, email text UNIQUE NULLS NOT DISTINCT);
INSERT INTO u2 VALUES (1, NULL);
INSERT INTO u2 VALUES (2, NULL);
```

```text
ERROR:  duplicate key value violates unique constraint "u2_email_key"
DETAIL:  Key (email)=(null) already exists.
```

The same rule makes composite unique constraints leaky: `UNIQUE (organization_id, external_id)` does
not stop duplicates when `external_id` is NULL. Use `NOT NULL` on the columns or `NULLS NOT DISTINCT`.

### Unique indexes: partial and expression uniqueness

A `UNIQUE` constraint covers plain columns. For anything more, create a **unique index**, which
enforces uniqueness the same way.

**Case-insensitive + ignoring soft-deleted rows**, a very common requirement:

```sql
CREATE TABLE accounts (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text NOT NULL,
    deleted_at  timestamptz
);

CREATE UNIQUE INDEX accounts_email_active_key
    ON accounts (lower(email))          -- expression: case-insensitive
    WHERE deleted_at IS NULL;           -- partial: only active accounts

INSERT INTO accounts (email) VALUES ('asha@example.com');
INSERT INTO accounts (email) VALUES ('ASHA@example.com');
```

```text
ERROR:  duplicate key value violates unique constraint "accounts_email_active_key"
DETAIL:  Key (lower(email))=(asha@example.com) already exists.
```

After the first account is soft-deleted, the same email can register again:

```sql
UPDATE accounts SET deleted_at = now() WHERE id = 1;
INSERT INTO accounts (email) VALUES ('Asha@Example.com') RETURNING id, email;
SELECT id, email, deleted_at IS NOT NULL AS deleted FROM accounts ORDER BY id;
```

```text
 id |      email       | deleted
----+------------------+---------
  1 | asha@example.com | t
  3 | Asha@Example.com | f
(2 rows)
```

(id 2 was used by the failed insert; gaps are normal.)

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ Need                             │ Use                             │
╞══════════════════════════════════╪═════════════════════════════════╡
│ Plain unique column(s)           │ UNIQUE constraint               │
├──────────────────────────────────┼─────────────────────────────────┤
│ At most one NULL                 │ UNIQUE NULLS NOT DISTINCT       │
│                                  │ (PostgreSQL 15+)                │
├──────────────────────────────────┼─────────────────────────────────┤
│ Case-insensitive                 │ Unique index on lower(col), or  │
│                                  │ store lowercase + CHECK, or     │
│                                  │ citext (ch 03)                  │
├──────────────────────────────────┼─────────────────────────────────┤
│ Unique among some rows only      │ Partial unique index: ... WHERE │
│ (active, not deleted, one        │ condition                       │
│ default per user)                │                                 │
├──────────────────────────────────┼─────────────────────────────────┤
│ Target of a foreign key          │ Must be a PRIMARY KEY or UNIQUE │
│                                  │ constraint (or a non-partial    │
│                                  │ unique index)                   │
├──────────────────────────────────┼─────────────────────────────────┤
│ Usable with ON CONFLICT          │ Constraint or unique index; for │
│                                  │ partial indexes, repeat the     │
│                                  │ WHERE in ON CONFLICT            │
└──────────────────────────────────┴─────────────────────────────────┘
```

More partial-unique examples you will use:

```sql
-- Only one default address per user
CREATE UNIQUE INDEX addresses_one_default ON addresses (user_id) WHERE is_default;

-- Only one active subscription per account
CREATE UNIQUE INDEX subscriptions_one_active ON subscriptions (account_id) WHERE ended_at IS NULL;
```

---

## 5.7 CHECK

🟢 **Essential**

A `CHECK` constraint is a boolean expression that must be true (or NULL) for every row.

```sql
CREATE TABLE products (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name          text          NOT NULL,
    price         numeric(10,2) NOT NULL
                  CONSTRAINT products_price_non_negative CHECK (price >= 0),
    sale_price    numeric(10,2),
    discount_pct  integer CHECK (discount_pct BETWEEN 0 AND 90),
    CONSTRAINT products_sale_below_price CHECK (sale_price < price)
);

INSERT INTO products (name, price, sale_price) VALUES ('Desk', 449, 399);   -- OK
INSERT INTO products (name, price, sale_price) VALUES ('Lamp', 45, NULL);   -- OK (see below)
INSERT INTO products (name, price, sale_price) VALUES ('Chair', 329, 400);
INSERT INTO products (name, price) VALUES ('Bad', -1);
INSERT INTO products (name, price, discount_pct) VALUES ('Bad', 10, 95);
```

```text
ERROR:  new row for relation "products" violates check constraint "products_sale_below_price"
DETAIL:  Failing row contains (3, Chair, 329.00, 400.00, null).
ERROR:  new row for relation "products" violates check constraint "products_price_non_negative"
DETAIL:  Failing row contains (4, Bad, -1.00, null, null).
ERROR:  new row for relation "products" violates check constraint "products_discount_pct_check"
DETAIL:  Failing row contains (5, Bad, 10.00, null, 95).
```

### ⚠️ CHECK passes when the result is NULL

The Lamp row has `sale_price = NULL`, so `sale_price < price` is `NULL`, not `false`, and a CHECK
**only rejects false**. That is usually right (no sale price means no rule to break), but it means a
CHECK never makes a column required. Combine with `NOT NULL` when needed, or write the NULL case
explicitly: `CHECK (sale_price IS NULL OR sale_price < price)` documents the intent.

### Useful CHECK patterns

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Rule                 │ CHECK expression                            │
╞══════════════════════╪═════════════════════════════════════════════╡
│ Non-negative /       │ CHECK (quantity > 0)                        │
│ positive             │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Range                │ CHECK (rating BETWEEN 1 AND 5)              │
├──────────────────────┼─────────────────────────────────────────────┤
│ Allowed values       │ CHECK (status IN ('draft', 'published',     │
│                      │ 'archived'))                                │
├──────────────────────┼─────────────────────────────────────────────┤
│ Not blank            │ CHECK (length(trim(title)) > 0)             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Format               │ CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')   │
├──────────────────────┼─────────────────────────────────────────────┤
│ Lowercase            │ CHECK (email = lower(email))                │
├──────────────────────┼─────────────────────────────────────────────┤
│ Max length           │ CHECK (length(bio) <= 2000)                 │
├──────────────────────┼─────────────────────────────────────────────┤
│ Ordering of two      │ CHECK (ends_at > starts_at)                 │
│ columns              │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ "If A then B"        │ CHECK (kind <> 'video' OR duration_seconds  │
│                      │ IS NOT NULL)                                │
├──────────────────────┼─────────────────────────────────────────────┤
│ "A if and only if B" │ CHECK ((status = 'done') = (completed_at IS │
│                      │ NOT NULL))                                  │
├──────────────────────┼─────────────────────────────────────────────┤
│ Exactly one of       │ CHECK (num_nonnulls(article_id, video_id) = │
│ several              │ 1)                                          │
├──────────────────────┼─────────────────────────────────────────────┤
│ At least one of      │ CHECK (email IS NOT NULL OR phone IS NOT    │
│ several              │ NULL)                                       │
├──────────────────────┼─────────────────────────────────────────────┤
│ JSON shape (basic)   │ CHECK (jsonb_typeof(settings) = 'object')   │
└──────────────────────┴─────────────────────────────────────────────┘
```

### What CHECK cannot do

```sql
CREATE TABLE c_sub (id int, n int CHECK (n > (SELECT 0)));
```

```text
ERROR:  cannot use subquery in check constraint
```

A CHECK sees **only the current row**. It cannot look at other rows or other tables. For those rules:

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Rule                           │ Tool                              │
╞════════════════════════════════╪═══════════════════════════════════╡
│ Unique across rows             │ UNIQUE / unique index             │
├────────────────────────────────┼───────────────────────────────────┤
│ Value exists in another table  │ FOREIGN KEY                       │
├────────────────────────────────┼───────────────────────────────────┤
│ No overlapping ranges          │ EXCLUDE (5.10)                    │
├────────────────────────────────┼───────────────────────────────────┤
│ Anything else across           │ Trigger (ch 11), or application   │
│ rows/tables ("a team has at    │ logic inside a transaction with   │
│ most 10 members")              │ locking (ch 09)                   │
└────────────────────────────────┴───────────────────────────────────┘
```

### ⚠️ Do not use time-dependent functions in CHECK

PostgreSQL accepts this, but it is a trap:

```sql
CREATE TABLE c_now (id int, d date CHECK (d >= current_date));   -- accepted!
```

The check runs only when a row is written. Tomorrow, yesterday's valid rows violate the rule, and a
backup restored later **fails** because restoring re-checks every row against the current date. CHECK
expressions should be **immutable**: same input, same answer, forever. Validate "date is in the
future" in the application at write time instead.

---

## 5.8 FOREIGN KEY

🟢 **Essential**

A **foreign key** says: "the value in this column must exist in that column of another table". It
is how PostgreSQL protects relationships.

```sql
CREATE TABLE authors (
    id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name  text NOT NULL
);

CREATE TABLE posts (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id  bigint NOT NULL REFERENCES authors(id),
    title      text   NOT NULL
);

INSERT INTO authors (name) VALUES ('Asha'), ('Ben');
INSERT INTO posts (author_id, title) VALUES (1, 'Hello'), (1, 'Second'), (2, 'Ben post');
```

The terminology:

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Term                     │ In this example                         │
╞══════════════════════════╪═════════════════════════════════════════╡
│ Referencing (child)      │ posts                                   │
│ table                    │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Foreign key column       │ posts.author_id                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Referenced (parent)      │ authors                                 │
│ table                    │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Referenced column        │ authors.id (must be PRIMARY KEY or      │
│                          │ UNIQUE)                                 │
└──────────────────────────┴─────────────────────────────────────────┘
```

### Foreign keys protect both directions

**Child side:** you cannot point at a parent that does not exist.

```sql
INSERT INTO posts (author_id, title) VALUES (99, 'Orphan');
```

```text
ERROR:  insert or update on table "posts" violates foreign key constraint "posts_author_id_fkey"
DETAIL:  Key (author_id)=(99) is not present in table "authors".
```

**Parent side:** you cannot remove a parent that still has children (by default).

```sql
DELETE FROM authors WHERE id = 1;
```

```text
ERROR:  update or delete on table "authors" violates foreign key constraint "posts_author_id_fkey" on table "posts"
DETAIL:  Key (id)=(1) is still referenced from table "posts".
```

🍃 MongoDB references are plain values: nothing stops `posts.authorId` from pointing at a deleted
user. Orphaned references are one of the most common data-quality problems found when migrating from
MongoDB.

### The referenced column must be unique

```sql
CREATE TABLE emails (address text);
CREATE TABLE notes (email text REFERENCES emails(address));
```

```text
ERROR:  there is no unique constraint matching given keys for referenced table "emails"
```

A foreign key must identify exactly one parent row, so the target must be a `PRIMARY KEY` or
`UNIQUE`. This is also why composite foreign keys (chapter 4.12) need a `UNIQUE (id, organization_id)`
on the parent.

### ⚠️ Foreign key columns are NOT indexed automatically

```sql
SELECT indexname FROM pg_indexes WHERE tablename = 'posts';
```

```text
 indexname
------------
 posts_pkey
(1 row)
```

PostgreSQL indexes the **referenced** side (it is a primary key or unique), but **not** the
referencing column `posts.author_id`. Without that index:

- "all posts by author 1" scans the whole `posts` table,
- **every delete of an author** scans the whole `posts` table to check for children, and with
  `ON DELETE CASCADE` the cascade is just as slow.

**Almost always add an index on every foreign key column:**

```sql
CREATE INDEX posts_author_id_idx ON posts (author_id);
```

(Exception: if a composite index already **starts with** the FK column, it serves this purpose.
Chapter 8 explains why.)

### Syntax variants

```sql
-- Column constraint, short form (references the parent's primary key)
author_id bigint REFERENCES authors,

-- Column constraint with explicit column and a name
author_id bigint CONSTRAINT posts_author_fkey REFERENCES authors(id),

-- Table constraint (required for composite keys)
FOREIGN KEY (project_id, organization_id) REFERENCES projects (id, organization_id),

-- Added later
ALTER TABLE posts ADD CONSTRAINT posts_author_fkey FOREIGN KEY (author_id) REFERENCES authors(id);
```

### Nullable foreign keys and composite foreign keys

- A **NULL** foreign key value is allowed and means "no parent" (an unassigned task). Add `NOT NULL`
  when the relationship is mandatory.
- For a **composite** foreign key, the default `MATCH SIMPLE` skips the check if **any** column is
  NULL, even if the others point nowhere. `MATCH FULL` requires all-NULL or all-valid:

```sql
CREATE TABLE pair_parent (a int, b int, PRIMARY KEY (a, b));
INSERT INTO pair_parent VALUES (1, 1);

CREATE TABLE pair_simple (a int, b int, FOREIGN KEY (a, b) REFERENCES pair_parent);
CREATE TABLE pair_full   (a int, b int, FOREIGN KEY (a, b) REFERENCES pair_parent MATCH FULL);

INSERT INTO pair_simple VALUES (999, NULL);   -- accepted: b is NULL, so nothing is checked
INSERT INTO pair_full   VALUES (999, NULL);
```

```text
ERROR:  insert or update on table "pair_full" violates foreign key constraint "pair_full_a_b_fkey"
DETAIL:  MATCH FULL does not allow mixing of null and nonnull key values.
```

For tenant-scoped keys like `(organization_id, assignee_id)` where `organization_id` is `NOT NULL`,
`MATCH SIMPLE` is exactly right: NULL assignee means unassigned.

### Self-referencing foreign keys

A table can reference itself, for hierarchies:

```sql
CREATE TABLE employees (
    id          int PRIMARY KEY,
    name        text NOT NULL,
    manager_id  int REFERENCES employees(id)      -- NULL for the top of the tree
);

INSERT INTO employees VALUES (1, 'CEO', NULL), (2, 'CTO', 1), (3, 'Engineer', 2);
INSERT INTO employees VALUES (4, 'Ghost', 42);   -- fails: no employee 42

SELECT e.name AS employee, m.name AS manager
FROM employees e LEFT JOIN employees m ON m.id = e.manager_id
ORDER BY e.id;
```

```text
 employee | manager
----------+---------
 CEO      | (null)
 CTO      | CEO
 Engineer | CTO
(3 rows)
```

A foreign key cannot prevent **cycles** (A manages B, B manages A). A simple `CHECK (manager_id <> id)`
stops direct self-loops; longer cycles need a trigger or application logic (chapter 11).

---

## 5.9 ON DELETE and ON UPDATE actions

🟢 **Essential** — decide this for **every** foreign key.

When a parent row is deleted (or its key updated), what should happen to the children?

```sql
FOREIGN KEY (...) REFERENCES parent (...)
    ON DELETE { NO ACTION | RESTRICT | CASCADE | SET NULL [ (cols) ] | SET DEFAULT [ (cols) ] }
    ON UPDATE { NO ACTION | RESTRICT | CASCADE | SET NULL | SET DEFAULT }
```

### All five actions, demonstrated

```sql
CREATE TABLE parents (id int PRIMARY KEY, name text);
INSERT INTO parents VALUES (1, 'one'), (2, 'two'), (3, 'three'), (4, 'four'), (5, 'five'), (0, 'default parent');

CREATE TABLE c_noaction (id int, parent_id int REFERENCES parents(id));                        -- default
CREATE TABLE c_restrict (id int, parent_id int REFERENCES parents(id) ON DELETE RESTRICT);
CREATE TABLE c_cascade  (id int, parent_id int REFERENCES parents(id) ON DELETE CASCADE);
CREATE TABLE c_setnull  (id int, parent_id int REFERENCES parents(id) ON DELETE SET NULL);
CREATE TABLE c_setdef   (id int, parent_id int DEFAULT 0 REFERENCES parents(id) ON DELETE SET DEFAULT);

INSERT INTO c_noaction VALUES (1, 1);
INSERT INTO c_restrict VALUES (1, 2);
INSERT INTO c_cascade  VALUES (1, 3), (2, 3);
INSERT INTO c_setnull  VALUES (1, 4);
INSERT INTO c_setdef   VALUES (1, 5);
```

```sql
DELETE FROM parents WHERE id = 1;     -- NO ACTION
```

```text
ERROR:  update or delete on table "parents" violates foreign key constraint "c_noaction_parent_id_fkey" on table "c_noaction"
DETAIL:  Key (id)=(1) is still referenced from table "c_noaction".
```

```sql
DELETE FROM parents WHERE id = 2;     -- RESTRICT: same error (difference explained below)
DELETE FROM parents WHERE id = 3;     -- CASCADE
SELECT * FROM c_cascade;              -- (0 rows): both children deleted too
DELETE FROM parents WHERE id = 4;     -- SET NULL
SELECT * FROM c_setnull;
```

```text
 id | parent_id
----+-----------
  1 |    (null)
(1 row)
```

```sql
DELETE FROM parents WHERE id = 5;     -- SET DEFAULT
SELECT * FROM c_setdef;
```

```text
 id | parent_id
----+-----------
  1 |         0
(1 row)
```

`SET DEFAULT` sets the column to its default (0), which must itself be a valid parent: deleting
parent 0 is then blocked by the same foreign key.

```text
┌─────────────┬─────────────────────────┬────────────────────────────┐
│ Action      │ When the parent is      │ Typical use                │
│             │ deleted                 │                            │
╞═════════════╪═════════════════════════╪════════════════════════════╡
│ NO ACTION   │ Error if children exist │ The safe default for most  │
│ (default)   │ (checked at end of      │ relationships              │
│             │ statement, or at commit │                            │
│             │ if deferred)            │                            │
├─────────────┼─────────────────────────┼────────────────────────────┤
│ RESTRICT    │ Error if children exist │ Same as NO ACTION in       │
│             │ (checked immediately,   │ practice; states intent    │
│             │ cannot be deferred)     │ explicitly                 │
├─────────────┼─────────────────────────┼────────────────────────────┤
│ CASCADE     │ Children are deleted    │ Children that cannot exist │
│             │ too (recursively)       │ without the parent:        │
│             │                         │ order_items of an order,   │
│             │                         │ comments of a post         │
├─────────────┼─────────────────────────┼────────────────────────────┤
│ SET NULL    │ Children's FK set to    │ Optional relationships:    │
│             │ NULL                    │ assignee, author of a      │
│             │                         │ comment kept after the     │
│             │                         │ author leaves              │
├─────────────┼─────────────────────────┼────────────────────────────┤
│ SET NULL    │ Only the listed FK      │ Composite tenant-scoped    │
│ (col)       │ columns set to NULL     │ keys (ch 04.12)            │
│             │ (PostgreSQL 15+)        │                            │
├─────────────┼─────────────────────────┼────────────────────────────┤
│ SET DEFAULT │ Children's FK set to    │ Rare: reassign to a        │
│             │ the column default      │ placeholder such as an     │
│             │                         │ "unassigned" bucket        │
└─────────────┴─────────────────────────┴────────────────────────────┘
```

### NO ACTION vs RESTRICT

They differ only for **deferrable** constraints (section 5.11). `NO ACTION` checks at the end of the
statement, or at commit when deferred, so a transaction may delete a parent and re-create it before
committing. `RESTRICT` checks immediately and cannot be deferred:

```sql
CREATE TABLE p2 (id int PRIMARY KEY);
CREATE TABLE ch_na (pid int REFERENCES p2 DEFERRABLE INITIALLY DEFERRED);   -- NO ACTION, deferred
INSERT INTO p2 VALUES (1), (2);
INSERT INTO ch_na VALUES (1);

BEGIN;
DELETE FROM p2 WHERE id = 1;          -- allowed for now
INSERT INTO p2 VALUES (1);            -- parent is back
COMMIT;                               -- checked here: OK
```

With `ON DELETE RESTRICT`, the same `DELETE` fails immediately. For everyday code, treat them as
equivalent.

### CASCADE chains: powerful and dangerous

```sql
CREATE TABLE orgs  (id int PRIMARY KEY);
CREATE TABLE projs (id int PRIMARY KEY, org_id  int NOT NULL REFERENCES orgs  ON DELETE CASCADE);
CREATE TABLE tsks  (id int PRIMARY KEY, proj_id int NOT NULL REFERENCES projs ON DELETE CASCADE);
CREATE TABLE cmts  (id int PRIMARY KEY, tsk_id  int NOT NULL REFERENCES tsks  ON DELETE CASCADE);

INSERT INTO orgs VALUES (1);
INSERT INTO projs VALUES (1, 1), (2, 1);
INSERT INTO tsks SELECT g, 1 + g % 2 FROM generate_series(1, 100) g;      -- 100 tasks
INSERT INTO cmts SELECT g, 1 + g % 100 FROM generate_series(1, 500) g;    -- 500 comments

DELETE FROM orgs WHERE id = 1;
```

```text
DELETE 1
```

```sql
SELECT (SELECT count(*) FROM projs) AS projects,
       (SELECT count(*) FROM tsks)  AS tasks,
       (SELECT count(*) FROM cmts)  AS comments;
```

```text
 projects | tasks | comments
----------+-------+----------
        0 |     0 |        0
(1 row)
```

`DELETE 1` reports **one** row, but 602 rows disappeared. On production data, one mistaken delete of a
parent can wipe out years of children, and a large cascade can hold locks for a long time.

**Guidelines for CASCADE:**

- Use it along **ownership** lines only: the child is part of the parent (order → order items,
  post → its comments, organization → its projects when deleting a whole tenant account).
- **Never** cascade from a shared or reference entity into business records: deleting a product must
  not delete order history; deleting a user should not silently delete their invoices.
- Index every FK column involved in a cascade, or every level becomes a full table scan.
- For huge deletes (a whole tenant), delete in batches from the leaves up in a background job, rather
  than one giant cascade.

### ON UPDATE

Updates to a referenced key are rare when you use surrogate keys (identity columns cannot even be
updated by default). `ON UPDATE CASCADE` is useful with **natural keys** that might change:

```sql
CREATE TABLE currencies (code char(3) PRIMARY KEY);
CREATE TABLE prices (id int, currency char(3) NOT NULL REFERENCES currencies(code) ON UPDATE CASCADE);
INSERT INTO currencies VALUES ('USD'), ('XXX');
INSERT INTO prices VALUES (1, 'XXX');

UPDATE currencies SET code = 'EUR' WHERE code = 'XXX';
SELECT * FROM prices;
```

```text
 id | currency
----+----------
  1 | EUR
(1 row)
```

### Decision guide

```text
┌───────────────────┬───────────────────┬────────────────────────────┐
│ Relationship      │ ON DELETE         │ Example                    │
╞═══════════════════╪═══════════════════╪════════════════════════════╡
│ Child is part of  │ CASCADE           │ order_items -> orders;     │
│ the parent        │                   │ task_labels -> tasks;      │
│                   │                   │ lesson_progress ->         │
│                   │                   │ enrollments                │
├───────────────────┼───────────────────┼────────────────────────────┤
│ Child references  │ NO ACTION /       │ order_items -> products;   │
│ a shared /        │ RESTRICT          │ orders -> customers        │
│ catalogue entity  │                   │                            │
├───────────────────┼───────────────────┼────────────────────────────┤
│ Optional link;    │ SET NULL          │ tasks.assignee_id ->       │
│ the child should  │                   │ users; comments.author_id  │
│ survive           │                   │ -> users                   │
├───────────────────┼───────────────────┼────────────────────────────┤
│ Join table rows   │ CASCADE on both   │ memberships ->             │
│                   │ sides             │ organizations and -> users │
├───────────────────┼───────────────────┼────────────────────────────┤
│ Audit / history / │ NO ACTION (and    │ invoices -> customers;     │
│ financial records │ prefer            │ payments -> orders         │
│                   │ deactivating the  │                            │
│                   │ parent)           │                            │
├───────────────────┼───────────────────┼────────────────────────────┤
│ 1:1 extension     │ CASCADE           │ user_settings -> users     │
│ table             │                   │                            │
└───────────────────┴───────────────────┴────────────────────────────┘
```

---

## 5.10 EXCLUDE constraints

🟡 **Important**

An **exclusion constraint** generalizes `UNIQUE`: instead of "no two rows are equal", it says "no two
rows satisfy this combination of operators". The classic use is **no overlapping time ranges**,
covered with a full example in [chapter 3.17](03-Data-Types.md#317-other-useful-types-bytea-inet-ranges):

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE room_bookings (
    id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    room_id  integer   NOT NULL,
    during   tstzrange NOT NULL,
    EXCLUDE USING gist (room_id WITH =, during WITH &&)    -- same room AND overlapping: forbidden
);
```

Read `room_id WITH =, during WITH &&` as: "two rows conflict if their `room_id`s are **equal** AND
their `during` ranges **overlap**". A `WHERE` clause can limit it, for example to ignore cancelled
bookings:

```sql
EXCLUDE USING gist (room_id WITH =, during WITH &&) WHERE (status <> 'cancelled')
```

Uses: room and resource bookings, staff shifts, rental periods, non-overlapping price validity
periods, one active subscription period per customer. Violations raise SQLSTATE `23P01`.

---

## 5.11 Deferrable constraints

🟡 **Important**

By default, constraints are checked **immediately**, after each statement (and `UNIQUE` even row by
row). A **deferrable** constraint can be postponed until `COMMIT`, so a transaction may pass through
temporarily invalid states as long as the final state is valid.

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Declaration           │ Behaviour                                  │
╞═══════════════════════╪════════════════════════════════════════════╡
│ (default) NOT         │ Checked immediately; cannot be postponed   │
│ DEFERRABLE            │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ DEFERRABLE INITIALLY  │ Checked immediately, unless a transaction  │
│ IMMEDIATE             │ runs SET CONSTRAINTS ... DEFERRED          │
├───────────────────────┼────────────────────────────────────────────┤
│ DEFERRABLE INITIALLY  │ Checked at COMMIT by default               │
│ DEFERRED              │                                            │
└───────────────────────┴────────────────────────────────────────────┘
```

Applies to `UNIQUE`, `PRIMARY KEY`, `FOREIGN KEY` and `EXCLUDE`; not to `NOT NULL` or `CHECK`, which
are always immediate.

### Use case 1: reordering items (swapping positions)

```sql
CREATE TABLE lessons (
    id          int PRIMARY KEY,
    section_id  int  NOT NULL,
    title       text NOT NULL,
    position    int  NOT NULL,
    CONSTRAINT lessons_section_position_key UNIQUE (section_id, position)
);
INSERT INTO lessons VALUES (1, 1, 'Intro', 1), (2, 1, 'Setup', 2);

-- Swap the two lessons in ONE statement:
UPDATE lessons SET position = CASE id WHEN 1 THEN 2 WHEN 2 THEN 1 END WHERE id IN (1, 2);
```

```text
ERROR:  duplicate key value violates unique constraint "lessons_section_position_key"
DETAIL:  Key (section_id, "position")=(1, 2) already exists.
```

Even a single statement fails: PostgreSQL checks a non-deferrable unique constraint **row by row**,
and after updating the first row two rows briefly have position 2. Make it deferrable:

```sql
ALTER TABLE lessons DROP CONSTRAINT lessons_section_position_key;
ALTER TABLE lessons ADD CONSTRAINT lessons_section_position_key
    UNIQUE (section_id, position) DEFERRABLE INITIALLY IMMEDIATE;

BEGIN;
SET CONSTRAINTS lessons_section_position_key DEFERRED;
UPDATE lessons SET position = 2 WHERE id = 1;     -- temporarily two rows at position 2
UPDATE lessons SET position = 1 WHERE id = 2;     -- valid again
COMMIT;                                           -- checked here: OK

SELECT id, title, position FROM lessons ORDER BY position;
```

```text
 id | title | position
----+-------+----------
  2 | Setup |        1
  1 | Intro |        2
(2 rows)
```

If the final state is still invalid, `COMMIT` fails and the whole transaction is rolled back:

```text
ERROR:  duplicate key value violates unique constraint "lessons_section_position_key"
DETAIL:  Key (section_id, "position")=(1, 1) already exists.
```

`INITIALLY IMMEDIATE` keeps normal statements strict and lets only the reordering code opt in.

### Use case 2: circular references

A team must have a captain, and the captain must be a player on the team. Each row needs the other
to exist first:

```sql
CREATE TABLE teams (id int PRIMARY KEY, name text NOT NULL, captain_id int NOT NULL);
CREATE TABLE players (
    id       int PRIMARY KEY,
    name     text NOT NULL,
    team_id  int  NOT NULL REFERENCES teams(id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE teams ADD CONSTRAINT teams_captain_fkey
    FOREIGN KEY (captain_id) REFERENCES players(id) DEFERRABLE INITIALLY DEFERRED;

BEGIN;
INSERT INTO teams VALUES (1, 'Rockets', 10);      -- captain 10 does not exist yet
INSERT INTO players VALUES (10, 'Asha', 1);
COMMIT;                                           -- both foreign keys satisfied now
```

Outside a transaction block, each statement commits on its own, so the first insert alone fails at
its own commit.

### Costs

- Deferred checks are queued in memory until commit; deferring constraints for huge bulk operations
  uses more memory.
- A deferrable unique constraint **cannot be used as the arbiter of `ON CONFLICT`**. Keep upsert
  targets non-deferrable.
- Errors appear at `COMMIT`, far from the statement that caused them, which makes debugging harder.

Use deferrable constraints for the specific cases that need them (reordering, circular references,
bulk swaps), not by default. An alternative for reordering is to move rows to a temporary range first
(`position = position + 1000`) and then to their final values.

---

## 5.12 Naming constraints and handling their errors in Node.js

🟡 **Important**

### Name your constraints

Unnamed constraints get generated names:

```text
┌──────────────────┬───────────────────────┬─────────────────────────┐
│ Constraint       │ Generated name        │ Example                 │
│                  │ pattern               │                         │
╞══════════════════╪═══════════════════════╪═════════════════════════╡
│ Primary key      │ table_pkey            │ posts_pkey              │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Unique           │ table_column(s)_key   │ users_email_key         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Check (column)   │ table_column_check    │ products_discount_pct_c │
│                  │                       │ heck                    │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Check            │ table_check,          │ events_check            │
│ (table-level,    │ table_check1 ...      │                         │
│ several columns) │                       │                         │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Foreign key      │ table_column(s)_fkey  │ posts_author_id_fkey    │
├──────────────────┼───────────────────────┼─────────────────────────┤
│ Exclusion        │ table_column(s)_excl  │ room_bookings_room_id_d │
│                  │                       │ uring_excl              │
└──────────────────┴───────────────────────┴─────────────────────────┘
```

`events_check` tells nobody what went wrong. Name rules that users or developers will see:

```sql
CONSTRAINT events_end_after_start CHECK (ends_at > starts_at)
CONSTRAINT products_price_non_negative CHECK (price >= 0)
```

A naming convention keeps them consistent: `table_column_purpose` with suffixes `_key` (unique),
`_fkey`, `_check` or a descriptive phrase, `_excl`.

### What Node.js receives

The `pg` driver exposes PostgreSQL's error fields on the error object. These are the actual values
from the examples in this chapter:

```text
{"code":"23505","constraint":"users_email_key","table":"users","detail":"Key (email)=(asha@example.com) already exists."}
{"code":"23503","constraint":"posts_author_id_fkey","table":"posts","detail":"Key (author_id)=(99) is not present in table \"authors\"."}
{"code":"23514","constraint":"products_price_non_negative","table":"products","detail":"Failing row contains (6, Bad, -1.00, null, null)."}
{"code":"23502","table":"posts","column":"title","detail":"Failing row contains (6, 1, null)."}
{"code":"23503","constraint":"posts_author_id_fkey","table":"posts","detail":"Key (id)=(1) is still referenced from table \"posts\"."}
```

Note that a NOT NULL violation reports the `column`, not a `constraint` (also in PostgreSQL 18, where
NOT NULL constraints have names).

```text
┌────────────┬──────────────────────────────┬────────────────────────┐
│ SQLSTATE   │ Name                         │ Typical HTTP response  │
╞════════════╪══════════════════════════════╪════════════════════════╡
│ 23505      │ unique_violation             │ 409 Conflict ("email   │
│            │                              │ already registered")   │
├────────────┼──────────────────────────────┼────────────────────────┤
│ 23503      │ foreign_key_violation        │ 422 or 400 ("project   │
│            │ (insert/update: parent       │ does not exist")       │
│            │ missing)                     │                        │
├────────────┼──────────────────────────────┼────────────────────────┤
│ 23503      │ foreign_key_violation        │ 409 Conflict ("project │
│            │ (delete: children exist)     │ still has tasks")      │
├────────────┼──────────────────────────────┼────────────────────────┤
│ 23514      │ check_violation              │ 422 Unprocessable      │
│            │                              │ Entity                 │
├────────────┼──────────────────────────────┼────────────────────────┤
│ 23502      │ not_null_violation           │ 422 (usually a bug:    │
│            │                              │ the API should have    │
│            │                              │ validated it)          │
├────────────┼──────────────────────────────┼────────────────────────┤
│ 23P01      │ exclusion_violation          │ 409 Conflict ("room    │
│            │                              │ already booked")       │
├────────────┼──────────────────────────────┼────────────────────────┤
│ 40001 /    │ serialization failure /      │ Retry the transaction  │
│ 40P01      │ deadlock                     │ (ch 09)                │
└────────────┴──────────────────────────────┴────────────────────────┘
```

### Mapping errors to API responses

```ts
import { DatabaseError } from 'pg';

// One place that knows what each named constraint means for users.
const CONSTRAINT_MESSAGES: Record<string, { status: number; message: string; field?: string }> = {
  users_email_key:             { status: 409, message: 'This email is already registered.', field: 'email' },
  posts_author_id_fkey:        { status: 422, message: 'Author does not exist.', field: 'authorId' },
  products_price_non_negative: { status: 422, message: 'Price cannot be negative.', field: 'price' },
  room_bookings_room_id_during_excl: { status: 409, message: 'The room is already booked for that time.' },
};

export function toHttpError(err: unknown) {
  if (!(err instanceof DatabaseError)) return null;

  const known = err.constraint ? CONSTRAINT_MESSAGES[err.constraint] : undefined;
  if (known) return known;

  switch (err.code) {
    case '23505': return { status: 409, message: 'Duplicate value.' };
    case '23503': return { status: 409, message: 'Related record missing or still in use.' };
    case '23514': return { status: 422, message: 'Invalid value.' };
    case '23502': return { status: 422, message: `Missing required field: ${err.column}` };
    case '23P01': return { status: 409, message: 'Conflicts with an existing record.' };
    default:      return null;   // unknown: log it and return 500
  }
}
```

In an Express error handler:

```ts
app.use((err, req, res, next) => {
  const mapped = toHttpError(err);
  if (mapped) return res.status(mapped.status).json({ error: mapped.message, field: mapped.field });
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});
```

This lets you **skip racy pre-checks** like `SELECT ... WHERE email = $1` before inserting: just
insert, and translate the unique violation. It is simpler, faster (one round trip) and correct under
concurrency. Never send `err.detail` to clients as-is: it can contain other users' data.

---

## 5.13 Adding constraints to existing tables safely

🟡 **Important** — the difference between a smooth migration and an outage.

### The problem

Adding a constraint to a table that already has data requires PostgreSQL to **check every existing
row**, and some forms hold strong locks while doing so. On a table with millions of rows that can block
the application for minutes. And if any existing row violates the rule, the `ALTER` fails.

```sql
CREATE TABLE legacy_orders (id int, total numeric);
INSERT INTO legacy_orders VALUES (1, 10), (2, -5);

ALTER TABLE legacy_orders ADD CONSTRAINT legacy_orders_total_check CHECK (total >= 0);
```

```text
ERROR:  check constraint "legacy_orders_total_check" of relation "legacy_orders" is violated by some row
```

### NOT VALID, then VALIDATE

Split the operation into two steps:

```sql
-- Step 1: add the constraint without checking existing rows (fast, brief lock)
ALTER TABLE legacy_orders
    ADD CONSTRAINT legacy_orders_total_check CHECK (total >= 0) NOT VALID;
```

From this moment, **new and updated rows are checked**:

```sql
INSERT INTO legacy_orders VALUES (3, -1);
```

```text
ERROR:  new row for relation "legacy_orders" violates check constraint "legacy_orders_total_check"
```

The old bad row is still there, so validation fails until you fix it:

```sql
ALTER TABLE legacy_orders VALIDATE CONSTRAINT legacy_orders_total_check;
-- ERROR:  check constraint "legacy_orders_total_check" of relation "legacy_orders" is violated by some row

UPDATE legacy_orders SET total = 0 WHERE total < 0;                       -- clean up

-- Step 2: check existing rows (slow on big tables, but does not block reads or writes)
ALTER TABLE legacy_orders VALIDATE CONSTRAINT legacy_orders_total_check;  -- ALTER TABLE
```

The same works for foreign keys:

```sql
ALTER TABLE evt ADD CONSTRAINT evt_acct_fkey
    FOREIGN KEY (acct_id) REFERENCES acct(id) NOT VALID;

-- Find the orphans that would block validation
SELECT e.* FROM evt e WHERE NOT EXISTS (SELECT 1 FROM acct a WHERE a.id = e.acct_id);

-- ... fix or delete them, then:
ALTER TABLE evt VALIDATE CONSTRAINT evt_acct_fkey;
```

`pg_constraint.convalidated` shows whether a constraint has been validated.

### Safe recipes for large, busy tables

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Goal                 │ Safe approach                               │
╞══════════════════════╪═════════════════════════════════════════════╡
│ Add CHECK            │ ADD CONSTRAINT ... CHECK (...) NOT VALID;   │
│                      │ then VALIDATE CONSTRAINT                    │
├──────────────────────┼─────────────────────────────────────────────┤
│ Add FOREIGN KEY      │ ADD CONSTRAINT ... FOREIGN KEY ... NOT      │
│                      │ VALID; then VALIDATE CONSTRAINT             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Add UNIQUE           │ CREATE UNIQUE INDEX CONCURRENTLY name ON t  │
│                      │ (col); then ALTER TABLE t ADD CONSTRAINT    │
│                      │ name UNIQUE USING INDEX name                │
├──────────────────────┼─────────────────────────────────────────────┤
│ Add PRIMARY KEY to   │ Same as UNIQUE: build the index             │
│ an existing column   │ concurrently, then ADD CONSTRAINT ...       │
│                      │ PRIMARY KEY USING INDEX                     │
├──────────────────────┼─────────────────────────────────────────────┤
│ SET NOT NULL         │ Add CHECK (col IS NOT NULL) NOT VALID;      │
│ (PostgreSQL 12-17)   │ VALIDATE it; then SET NOT NULL (skips the   │
│                      │ scan because of the valid CHECK); then drop │
│                      │ the CHECK                                   │
├──────────────────────┼─────────────────────────────────────────────┤
│ SET NOT NULL         │ ALTER TABLE t ADD CONSTRAINT name NOT NULL  │
│ (PostgreSQL 18+)     │ col NOT VALID; then VALIDATE CONSTRAINT     │
│                      │ name                                        │
├──────────────────────┼─────────────────────────────────────────────┤
│ Add a column with    │ Just do it: instant since PostgreSQL 11     │
│ NOT NULL DEFAULT     │                                             │
│ constant             │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Any ALTER on a busy  │ SET lock_timeout = '5s' first, so a blocked │
│ table                │ ALTER gives up instead of queueing every    │
│                      │ other query behind it                       │
└──────────────────────┴─────────────────────────────────────────────┘
```

PostgreSQL 18's new form, for reference:

```sql
-- PostgreSQL 18+
ALTER TABLE t ADD CONSTRAINT t_email_not_null NOT NULL email NOT VALID;   -- new rows checked
UPDATE t SET email = 'x' WHERE email IS NULL;                             -- clean up
ALTER TABLE t VALIDATE CONSTRAINT t_email_not_null;                       -- existing rows checked
```

Chapter 14 builds these into a migration workflow; chapter 15 explains locks.

### Cleaning dirty data first

Before adding each constraint, write a query that finds its violations (the exercise at the end of
this chapter does exactly this):

```text
┌─────────────────────┬──────────────────────────────────────────────┐
│ Constraint to add   │ Query to find violations                     │
╞═════════════════════╪══════════════════════════════════════════════╡
│ NOT NULL            │ SELECT * FROM t WHERE col IS NULL            │
├─────────────────────┼──────────────────────────────────────────────┤
│ UNIQUE (col)        │ SELECT col, count(*) FROM t GROUP BY col     │
│                     │ HAVING count(*) > 1                          │
├─────────────────────┼──────────────────────────────────────────────┤
│ Case-insensitive    │ ... GROUP BY lower(col) HAVING count(*) > 1  │
│ unique              │                                              │
├─────────────────────┼──────────────────────────────────────────────┤
│ CHECK (expr)        │ SELECT * FROM t WHERE NOT (expr)             │
├─────────────────────┼──────────────────────────────────────────────┤
│ FOREIGN KEY         │ SELECT * FROM child c WHERE c.fk IS NOT NULL │
│                     │ AND NOT EXISTS (SELECT 1 FROM parent p WHERE │
│                     │ p.id = c.fk)                                 │
└─────────────────────┴──────────────────────────────────────────────┘
```

---

## 5.14 Inspecting, renaming and dropping constraints

🟢 **Essential**

`\d table` lists a table's constraints. For queries, use the `pg_constraint` catalog:

```sql
SELECT conname, contype, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'products'::regclass
ORDER BY contype, conname;
```

```text
           conname           | contype |                       definition
-----------------------------+---------+--------------------------------------------------------
 products_discount_pct_check | c       | CHECK (((discount_pct >= 0) AND (discount_pct <= 90)))
 products_price_non_negative | c       | CHECK ((price >= (0)::numeric))
 products_sale_below_price   | c       | CHECK ((sale_price < price))
 products_pkey               | p       | PRIMARY KEY (id)
(4 rows)
```

`contype`: `p` primary key, `u` unique, `c` check, `f` foreign key, `x` exclusion, `n` not-null
(PostgreSQL 18+ lists NOT NULL constraints here too). The standard `information_schema.table_constraints`
view has similar information in a portable form.

```sql
ALTER TABLE products RENAME CONSTRAINT products_discount_pct_check TO products_discount_pct_range;
ALTER TABLE products DROP CONSTRAINT IF EXISTS products_discount_pct_range;
```

There is no `ALTER CONSTRAINT` to change a CHECK expression: drop it and add a new one (in the same
transaction, using `NOT VALID` + `VALIDATE` on big tables). `ALTER CONSTRAINT` is mainly used to
change the deferrability of a foreign key.

---

## 5.15 Relationships in depth

🟢 **Essential**

Chapter 4 decided **which** relationships exist. This section shows how to implement each one
precisely with constraints.

### One-to-many (1:N)

The foreign key goes on the **many** side. Combine with `NOT NULL` for a mandatory parent:

```sql
CREATE TABLE posts (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id  bigint NOT NULL REFERENCES authors(id),     -- each post has exactly one author
    title      text   NOT NULL
);
CREATE INDEX posts_author_id_idx ON posts (author_id);    -- always index the FK
```

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Variation                │ Implementation                          │
╞══════════════════════════╪═════════════════════════════════════════╡
│ Mandatory parent         │ NOT NULL foreign key                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Optional parent          │ Nullable foreign key                    │
├──────────────────────────┼─────────────────────────────────────────┤
│ Children are part of the │ ON DELETE CASCADE                       │
│ parent                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Children reference a     │ Default NO ACTION                       │
│ shared entity            │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ At most N children per   │ Not a constraint: trigger or locked     │
│ parent                   │ check in a transaction                  │
├──────────────────────────┼─────────────────────────────────────────┤
│ Children ordered within  │ position column + UNIQUE (parent_id,    │
│ the parent               │ position)                               │
└──────────────────────────┴─────────────────────────────────────────┘
```

### One-to-one (1:1)

A one-to-one relationship is a one-to-many with the "many" side limited to one, by making the
foreign key **unique**. Two implementations:

```sql
-- A) Shared primary key: the child's PK is also the FK (preferred)
CREATE TABLE user_settings (
    user_id  bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    theme    text NOT NULL DEFAULT 'system'
);

-- B) Own id + UNIQUE foreign key
CREATE TABLE user_profiles (
    id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id  bigint NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    bio      text
);

INSERT INTO user_profiles (user_id, bio) VALUES (1, 'Hello');
INSERT INTO user_profiles (user_id, bio) VALUES (1, 'Second profile');
```

```text
ERROR:  duplicate key value violates unique constraint "user_profiles_user_id_key"
DETAIL:  Key (user_id)=(1) already exists.
```

Without the `UNIQUE`, it would silently be one-to-many. In both forms the child row is **optional**
("zero or one"). A truly mandatory 1:1 (every user **must** have settings) cannot be expressed with a
foreign key alone; create both rows in one transaction, or simply keep the columns on the main table.

### Many-to-many (N:M)

A **join table** (also called junction, link or associative table) with two foreign keys:

```sql
CREATE TABLE task_labels (
    task_id   bigint NOT NULL REFERENCES tasks(id)  ON DELETE CASCADE,
    label_id  bigint NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    added_at  timestamptz NOT NULL DEFAULT now(),          -- relationship attributes go here
    PRIMARY KEY (task_id, label_id)                        -- no duplicate pairs
);
CREATE INDEX task_labels_label_id_idx ON task_labels (label_id);   -- for the reverse direction
```

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Design question   │ Recommendation                                 │
╞═══════════════════╪════════════════════════════════════════════════╡
│ Primary key       │ Composite (a_id, b_id) for pure links; add a   │
│                   │ surrogate id only if other tables reference    │
│                   │ the link (enrollments)                         │
├───────────────────┼────────────────────────────────────────────────┤
│ Duplicates        │ The composite PK (or a UNIQUE on the pair)     │
│                   │ prevents them                                  │
├───────────────────┼────────────────────────────────────────────────┤
│ Indexes           │ The PK index serves lookups by a_id; add an    │
│                   │ index on b_id for the reverse                  │
├───────────────────┼────────────────────────────────────────────────┤
│ Delete behaviour  │ Usually CASCADE from both sides: the link      │
│                   │ means nothing without both ends                │
├───────────────────┼────────────────────────────────────────────────┤
│ Extra data        │ role, quantity, added_at, added_by: columns on │
│                   │ the join table                                 │
├───────────────────┼────────────────────────────────────────────────┤
│ Adding a link     │ INSERT ... ON CONFLICT DO NOTHING              │
│ idempotently      │                                                │
└───────────────────┴────────────────────────────────────────────────┘
```

🍃 In MongoDB, many-to-many is usually an array of IDs on one or both sides
(`task.labelIds: [...]`), kept in sync by hand. The join table replaces both arrays, and the database
keeps it consistent.

### Self-referencing relationships

**Hierarchies (1:N within one table):** `manager_id REFERENCES employees(id)`,
`parent_task_id REFERENCES tasks(id)`, `parent_category_id REFERENCES categories(id)` (5.8).

**Graphs (N:M within one table):** followers, friendships, related products. A join table with two
foreign keys to the **same** table:

```sql
-- Directed: "A follows B" is different from "B follows A"
CREATE TABLE follows (
    follower_id  bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    followee_id  bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (follower_id, followee_id),
    CHECK (follower_id <> followee_id)                     -- cannot follow yourself
);
```

**Symmetric relationships** (friendship: if A is friends with B, B is friends with A) should be stored
**once**, not twice. Store the pair in a canonical order:

```sql
CREATE TABLE friendships (
    user_low    bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_high   bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_low, user_high),
    CHECK (user_low < user_high)                           -- canonical order; also no self-friendship
);

INSERT INTO friendships (user_low, user_high) VALUES (1, 2);                         -- OK
INSERT INTO friendships (user_low, user_high) VALUES (2, 1);                         -- wrong order
INSERT INTO friendships (user_low, user_high) VALUES (least(2, 1), greatest(2, 1));  -- same pair again
INSERT INTO friendships (user_low, user_high) VALUES (least(3, 1), greatest(3, 1));  -- OK
```

```text
ERROR:  new row for relation "friendships" violates check constraint "friendships_check"
ERROR:  duplicate key value violates unique constraint "friendships_pkey"
DETAIL:  Key (user_low, user_high)=(1, 2) already exists.
```

The application always inserts with `least()` / `greatest()`. Querying "friends of user 1":

```sql
SELECT CASE WHEN f.user_low = 1 THEN f.user_high ELSE f.user_low END AS friend_id
FROM friendships f
WHERE 1 IN (f.user_low, f.user_high)
ORDER BY 1;
```

```text
 friend_id
-----------
         2
         3
(2 rows)
```

### Relationships summary

```text
┌──────────────────────┬─────────────────────┬───────────────────────┐
│ Relationship         │ Implementation      │ Key constraint        │
╞══════════════════════╪═════════════════════╪═══════════════════════╡
│ 1:N                  │ FK on the child     │ NOT NULL if           │
│                      │                     │ mandatory; index the  │
│                      │                     │ FK                    │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ 1:1                  │ FK on the child     │ The UNIQUE is what    │
│                      │ that is also PK or  │ makes it 1:1          │
│                      │ UNIQUE              │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ N:M                  │ Join table with two │ Composite PK on the   │
│                      │ FKs                 │ pair                  │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Hierarchy            │ Nullable FK to the  │ CHECK (parent_id <>   │
│                      │ same table          │ id)                   │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Directed graph       │ Join table with two │ Composite PK + CHECK  │
│                      │ FKs to the same     │ (a <> b)              │
│                      │ table               │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Symmetric graph      │ Same, stored once   │ CHECK (a < b)         │
│                      │ in canonical order  │                       │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Polymorphic (one of  │ One nullable FK per │ CHECK                 │
│ several parents)     │ parent type         │ (num_nonnulls(...) =  │
│                      │                     │ 1) (ch 04.10)         │
├──────────────────────┼─────────────────────┼───────────────────────┤
│ Tenant-consistent    │ Composite FKs       │ UNIQUE (id,           │
│                      │ including the       │ tenant_id) on parents │
│                      │ tenant id           │ (ch 04.12)            │
└──────────────────────┴─────────────────────┴───────────────────────┘
```

---

## 5.16 Database constraints vs application validation

🟢 **Essential**

You need **both**. They have different jobs:

```text
┌──────────────────┬──────────────────────────┬──────────────────────┐
│                  │ Application validation   │ Database constraints │
│                  │ (Zod, Joi,               │                      │
│                  │ class-validator)         │                      │
╞══════════════════╪══════════════════════════╪══════════════════════╡
│ Purpose          │ Good user experience:    │ Correctness: the     │
│                  │ fast, specific,          │ data can never be    │
│                  │ translated messages      │ invalid              │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Sees             │ Only requests that pass  │ Every write from     │
│                  │ through that code        │ every client         │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Race-condition   │ No (for uniqueness,      │ Yes                  │
│ safe             │ existence, overlap)      │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Can check        │ Anything, including      │ The current row,     │
│                  │ calls to other services  │ uniqueness,          │
│                  │                          │ references, overlaps │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Message quality  │ Excellent, per field     │ Technical; must be   │
│                  │                          │ mapped (5.12)        │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Runs             │ Before the database      │ During the write     │
│                  │ round trip               │                      │
└──────────────────┴──────────────────────────┴──────────────────────┘
```

A practical split:

```mermaid
flowchart LR
    A["Request"] --> B["Schema validation (Zod)<br/>types, formats, lengths,<br/>required fields"]
    B -- "invalid" --> E1["400 with field errors"]
    B -- "valid" --> C["INSERT / UPDATE"]
    C --> D{"Database constraints<br/>NOT NULL, CHECK, UNIQUE,<br/>FK, EXCLUDE"}
    D -- "ok" --> OK["201 / 200"]
    D -- "23505, 23503, 23P01" --> E2["409 / 422 via<br/>constraint-name mapping"]
```

- **Format and shape rules** (email format, password strength, required fields, max lengths): validate
  in the app **and** keep the important ones as CHECK / NOT NULL in the database.
- **Uniqueness, existence, overlap**: let the **database** decide, and map the error. Do not pre-check
  with a SELECT; it is slower and still racy.
- **Business rules across many rows** ("max 10 members on the free plan"): application logic inside a
  transaction with appropriate locking (chapter 9), or a trigger (chapter 11).

---

## Common mistakes

```text
┌─────────────────────────┬──────────────────────┬───────────────────┐
│ Mistake                 │ Consequence          │ Fix               │
╞═════════════════════════╪══════════════════════╪═══════════════════╡
│ Validation only in      │ Bad data from        │ Constraints in    │
│ application code        │ scripts, imports,    │ the database too  │
│                         │ other services,      │                   │
│                         │ races                │                   │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ SELECT-then-INSERT to   │ Duplicates under     │ UNIQUE constraint │
│ check uniqueness        │ concurrency          │ + map 23505       │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Nullable columns by     │ Three-valued logic   │ NOT NULL unless   │
│ default                 │ bugs; missing data   │ NULL has a        │
│                         │                      │ meaning           │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Sending explicit NULL   │ not-null violation   │ Omit the column   │
│ and expecting the       │ or NULL stored       │ or use DEFAULT    │
│ DEFAULT                 │                      │                   │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Forgetting UNIQUE       │ Duplicate "unique"   │ NOT NULL, or      │
│ allows many NULLs       │ rows with NULL parts │ NULLS NOT         │
│                         │                      │ DISTINCT (15+)    │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Case-sensitive unique   │ Duplicate accounts   │ Lowercase +       │
│ emails                  │                      │ CHECK, or unique  │
│                         │                      │ index on          │
│                         │                      │ lower(email)      │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Plain UNIQUE with soft  │ Deleted users block  │ Partial unique    │
│ delete                  │ re-registration      │ index WHERE       │
│                         │                      │ deleted_at IS     │
│                         │                      │ NULL              │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Not indexing foreign    │ Slow joins; every    │ CREATE INDEX on   │
│ key columns             │ parent delete scans  │ each FK column    │
│                         │ the child table      │                   │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ CASCADE from shared     │ Deleting a product   │ NO ACTION;        │
│ entities                │ or user wipes        │ deactivate        │
│                         │ business history     │ instead of delete │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Not deciding ON DELETE  │ Surprise errors in   │ Decide per FK     │
│ at all                  │ production           │ during design     │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ now() / current_date in │ Old rows become      │ Immutable CHECKs; │
│ CHECK                   │ invalid; restores    │ time rules in the │
│                         │ fail                 │ app               │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Unnamed table-level     │ Errors like          │ Name constraints  │
│ CHECKs                  │ events_check         │                   │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Adding constraints to   │ Long locks; failed   │ NOT VALID +       │
│ big tables in one step  │ migrations           │ VALIDATE;         │
│                         │                      │ CONCURRENTLY for  │
│                         │                      │ unique indexes    │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Storing symmetric       │ Inconsistent pairs   │ Canonical order   │
│ relationships twice     │                      │ with CHECK (a <   │
│                         │                      │ b)                │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ 1:1 without UNIQUE on   │ Silently becomes 1:N │ PK or UNIQUE on   │
│ the FK                  │                      │ the FK column     │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Leaking err.detail to   │ Exposes other users' │ Map to generic    │
│ API clients             │ data                 │ messages          │
└─────────────────────────┴──────────────────────┴───────────────────┘
```

---

## Best practices

1. **Declare every rule the database can enforce**: NOT NULL, UNIQUE, CHECK, FK, EXCLUDE.
2. **NOT NULL by default**; NULL only with a documented meaning.
3. **Surrogate PK on every entity table**; natural keys as `UNIQUE`.
4. **Scope uniqueness correctly** (`UNIQUE (organization_id, name)`) and use **partial / expression
   unique indexes** for soft deletes and case-insensitive values.
5. **Name constraints** that users or developers will see, with a consistent convention.
6. **Index every foreign key column.**
7. **Choose ON DELETE deliberately**: CASCADE for owned children, NO ACTION for shared entities,
   SET NULL for optional links.
8. **Keep CHECK expressions immutable** and row-local.
9. **Use deferrable constraints only where needed** (reordering, circular references).
10. **Map constraint errors in one place** in your API, and skip racy pre-check queries.
11. **Add constraints to existing tables with NOT VALID + VALIDATE**, unique indexes `CONCURRENTLY`,
    and `lock_timeout`.
12. **Find and fix violations with queries first**, then add the constraint.

---

## Key takeaways

- Constraints are rules PostgreSQL checks on every write from every client; only the database can
  enforce uniqueness and references without race conditions.
- `NOT NULL` requires a value; an explicit `NULL` does **not** trigger a `DEFAULT`.
- `PRIMARY KEY` = `UNIQUE` + `NOT NULL`, one per table, automatically indexed.
- `UNIQUE` allows many NULLs (unless `NULLS NOT DISTINCT`, 15+); unique **indexes** add partial and
  expression uniqueness (soft delete, case-insensitive).
- `CHECK` rejects only `false` (NULL passes), sees only the current row, and should be immutable.
- `FOREIGN KEY` needs a unique target, protects both directions, and is **not indexed automatically**
  on the child.
- `ON DELETE`: `NO ACTION` (default) / `RESTRICT` block; `CASCADE` deletes children recursively;
  `SET NULL` / `SET DEFAULT` detach them. `SET NULL (col)` (15+) for composite keys.
- `EXCLUDE` prevents conflicts such as overlapping bookings.
- Deferrable constraints are checked at `COMMIT`: for reordering and circular references.
- Errors carry SQLSTATE codes (`23505`, `23503`, `23514`, `23502`, `23P01`) and constraint names; map
  them to HTTP responses in one place.
- On existing tables: find violations, fix them, then `ADD ... NOT VALID` and `VALIDATE`.
- 1:1 = unique FK; N:M = join table with composite PK; symmetric pairs stored once in canonical order.

---

## Practical exercise

**Scenario:** you have inherited a small library system that was built with **no constraints except
primary keys**. The data is already dirty. Your job: find the problems, clean them, and harden the
schema so they can never happen again.

Load the starting database from [sql/05-library-dirty.sql](sql/05-library-dirty.sql):

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/05-library-dirty.sql
docker exec -it pg-learn psql -U dev -d library
```

```sql
CREATE TABLE members (id integer PRIMARY KEY, email text, full_name text, status text);
CREATE TABLE books   (id integer PRIMARY KEY, isbn text, title text, copies integer);
CREATE TABLE loans   (id integer PRIMARY KEY, member_id integer, book_id integer,
                      loaned_at timestamptz, due_at timestamptz, returned_at timestamptz);
```

**The rules the business wants:**

1. Every member has an email, unique **case-insensitively**, stored in lowercase; a name; and a status
   of `active` or `suspended` (default `active`).
2. Every book has a unique ISBN, a title, and a number of copies that is never negative.
3. Every loan belongs to an existing member and an existing book, has a loan time (default now) and a
   due time **after** the loan time. A return time, if present, is not before the loan time.
4. A member cannot have **two active (unreturned) loans of the same book**.
5. A member with loans cannot be deleted.

**Tasks:**

- **A.** For each rule, write a query that finds the rows that currently violate it.
- **B.** Clean the data in **one transaction**. Make sensible decisions (merge duplicates, fix typos,
  remove orphans) and write down each decision.
- **C.** Add all constraints and indexes. Add the foreign keys with `NOT VALID` + `VALIDATE`, as you
  would on a large production table.
- **D.** Prove each rule with an insert, update or delete that now fails.

<details>
<summary><strong>Show solution</strong></summary>

**A. Find the violations**

```sql
-- Rule 1: duplicate emails (case-insensitive), missing emails, invalid statuses
SELECT lower(email) AS email, array_agg(id ORDER BY id) AS member_ids
FROM members WHERE email IS NOT NULL
GROUP BY lower(email) HAVING count(*) > 1;
```

```text
      email       | member_ids
------------------+------------
 asha@example.com | {1,2}
(1 row)
```

```sql
SELECT id, full_name FROM members WHERE email IS NULL;
```

```text
 id | full_name
----+------------
  3 | Ben Carter
(1 row)
```

```sql
SELECT id, full_name, status FROM members WHERE status NOT IN ('active', 'suspended');
```

```text
 id | full_name | status
----+-----------+--------
  4 | Chen Li   | actve
(1 row)
```

```sql
-- Rule 2: duplicate ISBNs, negative copies
SELECT isbn, array_agg(id ORDER BY id) AS book_ids FROM books GROUP BY isbn HAVING count(*) > 1;
```

```text
      isbn      | book_ids
----------------+----------
 978-1449373320 | {2,3}
(1 row)
```

```sql
SELECT id, title, copies FROM books WHERE copies < 0;
```

```text
 id |           title            | copies
----+----------------------------+--------
  4 | Head First Design Patterns |     -1
(1 row)
```

```sql
-- Rule 3: orphaned loans, impossible dates
SELECT l.id, l.member_id FROM loans l
WHERE NOT EXISTS (SELECT 1 FROM members m WHERE m.id = l.member_id);
```

```text
 id | member_id
----+-----------
  3 |        99
(1 row)
```

```sql
SELECT id, loaned_at, due_at, returned_at FROM loans
WHERE due_at <= loaned_at OR returned_at < loaned_at;
```

```text
 id |       loaned_at        |         due_at         |      returned_at
----+------------------------+------------------------+------------------------
  4 | 2026-11-10 10:00:00+00 | 2026-11-01 10:00:00+00 | (null)
  5 | 2026-11-12 10:00:00+00 | 2026-11-26 10:00:00+00 | 2026-11-11 10:00:00+00
(2 rows)
```

(The same `NOT EXISTS` query on `book_id` finds no orphaned books.)

```sql
-- Rule 4: two active loans of the same book by the same member
SELECT member_id, book_id, array_agg(id ORDER BY id) AS loan_ids
FROM loans WHERE returned_at IS NULL
GROUP BY member_id, book_id HAVING count(*) > 1;
```

```text
 member_id | book_id | loan_ids
-----------+---------+----------
         1 |       2 | {2,6}
(1 row)
```

**B. Clean the data (one transaction)**

```sql
BEGIN;

-- Member 2 is a duplicate of member 1: move their loans, then delete the duplicate
UPDATE loans SET member_id = 1 WHERE member_id = 2;       -- UPDATE 0 (no loans), but always check
DELETE FROM members WHERE id = 2;

UPDATE members SET email = lower(email);                  -- normalize
UPDATE members SET email = 'ben@example.com' WHERE id = 3; -- obtained from the member
UPDATE members SET status = 'active' WHERE status = 'actve';

-- Book 3 duplicates book 2: move loans, delete the duplicate
UPDATE loans SET book_id = 2 WHERE book_id = 3;
DELETE FROM books WHERE id = 3;
UPDATE books SET copies = 0 WHERE copies < 0;             -- needs a stock count later

DELETE FROM loans WHERE id = 3;                           -- member 99 does not exist
UPDATE loans SET due_at = loaned_at + interval '14 days' WHERE id = 4;   -- standard loan period
UPDATE loans SET returned_at = NULL WHERE id = 5;         -- impossible return: treat as not returned
UPDATE loans SET returned_at = '2026-11-21 10:00+00' WHERE id = 2;      -- loan 6 replaced loan 2

COMMIT;
```

Each of these is a **business decision** (merge vs delete, which duplicate wins, what an impossible
date means). In real life, confirm them with the people who own the data, and keep a record of
what you changed.

**C. Add constraints and indexes**

```sql
ALTER TABLE members
    ALTER COLUMN email     SET NOT NULL,
    ALTER COLUMN full_name SET NOT NULL,
    ALTER COLUMN status    SET NOT NULL,
    ALTER COLUMN status    SET DEFAULT 'active',
    ADD CONSTRAINT members_email_lowercase CHECK (email = lower(email)),
    ADD CONSTRAINT members_email_key       UNIQUE (email),
    ADD CONSTRAINT members_status_valid    CHECK (status IN ('active', 'suspended'));

ALTER TABLE books
    ALTER COLUMN isbn   SET NOT NULL,
    ALTER COLUMN title  SET NOT NULL,
    ALTER COLUMN copies SET NOT NULL,
    ADD CONSTRAINT books_isbn_key            UNIQUE (isbn),
    ADD CONSTRAINT books_copies_non_negative CHECK (copies >= 0);

ALTER TABLE loans
    ALTER COLUMN member_id SET NOT NULL,
    ALTER COLUMN book_id   SET NOT NULL,
    ALTER COLUMN loaned_at SET NOT NULL,
    ALTER COLUMN loaned_at SET DEFAULT now(),
    ALTER COLUMN due_at    SET NOT NULL,
    ADD CONSTRAINT loans_member_fkey FOREIGN KEY (member_id) REFERENCES members(id) NOT VALID,
    ADD CONSTRAINT loans_book_fkey   FOREIGN KEY (book_id)   REFERENCES books(id)   NOT VALID,
    ADD CONSTRAINT loans_due_after_loan    CHECK (due_at > loaned_at),
    ADD CONSTRAINT loans_return_after_loan CHECK (returned_at >= loaned_at);

ALTER TABLE loans VALIDATE CONSTRAINT loans_member_fkey;
ALTER TABLE loans VALIDATE CONSTRAINT loans_book_fkey;

-- Rule 4: partial unique index
CREATE UNIQUE INDEX loans_one_active_per_member_book
    ON loans (member_id, book_id) WHERE returned_at IS NULL;

-- Index the foreign keys
CREATE INDEX loans_member_id_idx ON loans (member_id);
CREATE INDEX loans_book_id_idx   ON loans (book_id);
```

Notes:

- Storing emails lowercase **plus** a CHECK makes the plain `UNIQUE (email)` case-insensitive in
  effect, and keeps lookups simple (`WHERE email = lower($1)`).
- Rule 5 needs no extra work: the foreign key's default `NO ACTION` blocks deleting a member with
  loans. Both FKs stay `NO ACTION` on purpose: loans are history.
- The `loans_member_id_idx` index is technically redundant with the partial unique index for some
  queries, but the partial index only covers active loans; history queries need the full index.

**D. Prove the rules**

```sql
INSERT INTO members (id, email, full_name) VALUES (6, 'Asha@Example.com', 'Dup');
-- ERROR:  new row for relation "members" violates check constraint "members_email_lowercase"

INSERT INTO members (id, email, full_name) VALUES (6, 'asha@example.com', 'Dup');
-- ERROR:  duplicate key value violates unique constraint "members_email_key"

INSERT INTO members (id, email, full_name, status) VALUES (6, 'eve@example.com', 'Eve', 'banned');
-- ERROR:  new row for relation "members" violates check constraint "members_status_valid"

INSERT INTO books VALUES (5, '978-0134757599', 'Refactoring again', 1);
-- ERROR:  duplicate key value violates unique constraint "books_isbn_key"

INSERT INTO loans (id, member_id, book_id, due_at) VALUES (7, 42, 1, now() + interval '14 days');
-- ERROR:  insert or update on table "loans" violates foreign key constraint "loans_member_fkey"

INSERT INTO loans (id, member_id, book_id, due_at) VALUES (7, 1, 2, now() + interval '14 days');
-- ERROR:  duplicate key value violates unique constraint "loans_one_active_per_member_book"

INSERT INTO loans (id, member_id, book_id, loaned_at, due_at) VALUES (8, 1, 2, '2026-11-28', '2026-11-27');
-- ERROR:  new row for relation "loans" violates check constraint "loans_due_after_loan"

DELETE FROM members WHERE id = 1;
-- ERROR:  update or delete on table "members" violates foreign key constraint "loans_member_fkey" on table "loans"
```

The final state of the loans:

```sql
SELECT l.id, m.full_name, b.title, l.due_at::date AS due, l.returned_at IS NOT NULL AS returned
FROM loans l
JOIN members m ON m.id = l.member_id
JOIN books b   ON b.id = l.book_id
ORDER BY l.id;
```

```text
 id | full_name |                 title                 |    due     | returned
----+-----------+---------------------------------------+------------+----------
  1 | Asha Rao  | Refactoring                           | 2026-11-15 | t
  2 | Asha Rao  | Designing Data-Intensive Applications | 2026-12-04 | t
  4 | Chen Li   | Designing Data-Intensive Applications | 2026-11-24 | f
  5 | Dina Shah | Refactoring                           | 2026-11-26 | f
  6 | Asha Rao  | Designing Data-Intensive Applications | 2026-12-05 | f
(5 rows)
```

**Stretch goals:**

- Map each constraint name to an HTTP status and message with the `toHttpError` pattern from 5.12.
- Rule 6: "a book cannot be on loan more times than it has copies". Why can't a CHECK or UNIQUE
  enforce this? (Answer: it depends on counting **other rows**. Use a transaction that locks the book
  row and counts active loans (chapter 9), or a trigger (chapter 11).)

</details>

---

## Related files

- Previous: [04-Database-Design.md](04-Database-Design.md)
- Next: [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md)
- Range types used by EXCLUDE: [03-Data-Types.md § 3.17](03-Data-Types.md#317-other-useful-types-bytea-inet-ranges)
- Indexes, including partial, expression and CONCURRENTLY: [08-Indexes.md](08-Indexes.md)
- Transactions, locking and race conditions: [09-Transactions.md](09-Transactions.md)
- Triggers for cross-row rules: [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)
- Error handling with the `pg` driver: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Zero-downtime migrations: [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)

**Sources**

- Constraints — <https://www.postgresql.org/docs/17/ddl-constraints.html>
- CREATE TABLE (constraint syntax, DEFERRABLE, MATCH, ON DELETE) — <https://www.postgresql.org/docs/17/sql-createtable.html>
- ALTER TABLE (NOT VALID, VALIDATE CONSTRAINT, USING INDEX, lock levels) — <https://www.postgresql.org/docs/17/sql-altertable.html>
- PostgreSQL 18 ALTER TABLE (NOT NULL ... NOT VALID) — <https://www.postgresql.org/docs/18/sql-altertable.html>
- SET CONSTRAINTS — <https://www.postgresql.org/docs/17/sql-set-constraints.html>
- Unique indexes and partial indexes — <https://www.postgresql.org/docs/17/indexes-unique.html>, <https://www.postgresql.org/docs/17/indexes-partial.html>
- Error codes (SQLSTATE) — <https://www.postgresql.org/docs/17/errcodes-appendix.html>
- node-postgres error fields (`DatabaseError` in pg-protocol) — <https://github.com/brianc/node-postgres/blob/master/packages/pg-protocol/src/messages.ts>
