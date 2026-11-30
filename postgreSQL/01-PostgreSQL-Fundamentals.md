# Chapter 1 — PostgreSQL Fundamentals

> **Goal of this chapter:** understand what PostgreSQL is, how a relational database thinks
> differently from MongoDB, how PostgreSQL works inside (at the level an application engineer
> needs), how to install it and connect to it, and how its objects are organized: cluster →
> database → schema → table → row and column. By the end you will create a real database,
> tables, and data, and query it.
>
> **Prerequisites:** none. Have the Docker setup from [00-README.md § 6](00-README.md#6-set-up-a-practice-environment-5-minutes) running.
> **Next:** [02-SQL-Essentials.md](02-SQL-Essentials.md)

---

## Table of contents

- [1.1 What PostgreSQL is](#11-what-postgresql-is)
- [1.2 Why PostgreSQL, and when to choose it over MongoDB](#12-why-postgresql-and-when-to-choose-it-over-mongodb)
- [1.3 Relational database fundamentals](#13-relational-database-fundamentals)
- [1.4 SQL fundamentals](#14-sql-fundamentals)
- [1.5 PostgreSQL architecture](#15-postgresql-architecture)
- [1.6 Installation and setup](#16-installation-and-setup)
- [1.7 psql: the command-line client](#17-psql-the-command-line-client)
- [1.8 The object hierarchy: cluster, database, schema, table](#18-the-object-hierarchy-cluster-database-schema-table)
- [1.9 Databases](#19-databases)
- [1.10 Schemas](#110-schemas)
- [1.11 Tables, rows and columns](#111-tables-rows-and-columns)
- [1.12 PostgreSQL data types (overview)](#112-postgresql-data-types-overview)
- [1.13 Identifiers, naming and case sensitivity](#113-identifiers-naming-and-case-sensitivity)
- [1.14 Putting it together: your first real database](#114-putting-it-together-your-first-real-database)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 1.1 What PostgreSQL is

🟢 **Essential**

**PostgreSQL** (say "post-gress-Q-L", usually shortened to **Postgres**) is an open-source
**relational database management system** (RDBMS). It stores data in **tables** made of
**rows** and **columns**, lets you link tables to each other, and lets you read and change data
with a language called **SQL** (Structured Query Language).

Some facts worth knowing:

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Fact          │ Detail                                             │
╞═══════════════╪════════════════════════════════════════════════════╡
│ Origin        │ Started as the POSTGRES project at UC Berkeley in  │
│               │ 1986; SQL support added in 1995 and renamed        │
│               │ PostgreSQL in 1996                                 │
├───────────────┼────────────────────────────────────────────────────┤
│ License       │ PostgreSQL License (similar to MIT): free for any  │
│               │ use, including commercial                          │
├───────────────┼────────────────────────────────────────────────────┤
│ Owner         │ No single company owns it; developed by a global   │
│               │ community                                          │
├───────────────┼────────────────────────────────────────────────────┤
│ Release cycle │ One major version per year (e.g. 16 in 2023, 17 in │
│               │ 2024); each is supported for 5 years               │
├───────────────┼────────────────────────────────────────────────────┤
│ Standards     │ Very close to the SQL standard, plus many useful   │
│               │ extensions                                         │
├───────────────┼────────────────────────────────────────────────────┤
│ Who uses it   │ Apple, Instagram, Reddit, Spotify, Stripe, Notion, │
│               │ and most cloud providers offer it as a managed     │
│               │ service                                            │
├───────────────┼────────────────────────────────────────────────────┤
│ Managed       │ AWS RDS and Aurora, Google Cloud SQL and AlloyDB,  │
│ offerings     │ Azure Database, Supabase, Neon, Render, Railway    │
└───────────────┴────────────────────────────────────────────────────┘
```

### What "database management system" means

A database system is not just "a place where data lives". It is a **server program** that:

1. **Stores** data safely on disk, and survives crashes and power cuts without losing committed data.
2. **Answers questions** about the data (queries), and picks the fastest way to answer them.
3. **Enforces rules** you define: "email must be unique", "every order must belong to a real user",
   "price can never be negative".
4. **Handles many clients at once** without them corrupting each other's work (concurrency).
5. **Controls access**: who can read or change which data.

You already know this shape from MongoDB: `mongod` is a server, your Node.js app is a client, and
they talk over a network connection. PostgreSQL works the same way at this level.

### Why it is called "object-relational"

The official description is an **object-relational** database. In practice this means PostgreSQL
is relational at its core, but also supports things classic relational databases did not: custom
data types, arrays, JSON documents (`jsonb`), inheritance, and extensions that add whole new
features (for example `pgvector` for AI embeddings, `PostGIS` for maps, `pg_trgm` for fuzzy text
search). This flexibility is a big reason teams pick PostgreSQL.

---

## 1.2 Why PostgreSQL, and when to choose it over MongoDB

🟢 **Essential** · 🍃 **MongoDB comparison**

### The core difference in one sentence

MongoDB stores **self-contained documents** and lets each document have its own shape.
PostgreSQL stores **rows in tables with a fixed, enforced shape**, and connects related data
through **relationships** that the database understands and protects.

```mermaid
flowchart LR
    subgraph Mongo["MongoDB: one document holds everything"]
        D1["order document<br/>{ _id, user: {name, email},<br/>items: [ {product, qty, price}, ... ],<br/>total }"]
    end
    subgraph PG["PostgreSQL: each fact stored once, linked by keys"]
        U["users<br/>id, name, email"]
        O["orders<br/>id, user_id, total"]
        I["order_items<br/>order_id, product_id, qty, price"]
        P["products<br/>id, name, price"]
        U -- "1 to many" --> O
        O -- "1 to many" --> I
        P -- "1 to many" --> I
    end
```

In MongoDB, if a user changes their email, every order document that embedded the old email is
now out of date. In PostgreSQL the email lives in exactly **one** row of `users`; every order
just points to that user by `user_id`, so there is nothing to keep in sync.

### Side-by-side comparison

```text
┌───────────────────┬──────────────────────┬─────────────────────────┐
│ Topic             │ MongoDB              │ PostgreSQL              │
╞═══════════════════╪══════════════════════╪═════════════════════════╡
│ Data model        │ Documents (BSON) in  │ Rows in tables, linked  │
│                   │ collections          │ by keys                 │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Schema            │ Flexible; enforced   │ Strict; enforced by the │
│                   │ only if you add      │ database on every write │
│                   │ validation           │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Relationships     │ Embed, or reference  │ Foreign keys + JOIN, a  │
│                   │ + $lookup            │ core feature            │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Integrity rules   │ Mostly in            │ In the database: NOT    │
│                   │ application code     │ NULL, UNIQUE, CHECK,    │
│                   │ (Mongoose)           │ FOREIGN KEY             │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Transactions      │ Supported (since     │ Every statement runs in │
│                   │ 4.0), with limits    │ a transaction; full     │
│                   │ and extra cost       │ ACID is the default     │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Query language    │ JSON-style query     │ SQL, a declarative      │
│                   │ objects, aggregation │ standard language       │
│                   │ pipeline             │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Reporting /       │ Aggregation pipeline │ GROUP BY, window        │
│ analytics         │                      │ functions, CTEs; very   │
│                   │                      │ strong                  │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Semi-structured   │ Native               │ jsonb columns,          │
│ data              │                      │ indexable               │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Horizontal        │ Built-in sharding    │ Vertical first; read    │
│ scaling           │                      │ replicas; sharding via  │
│                   │                      │ extensions (Citus) or   │
│                   │                      │ app design              │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Typical sweet     │ Event logs, catalogs │ Business data: users,   │
│ spot              │ with very different  │ orders, payments,       │
│                   │ shapes, rapid        │ inventory, permissions  │
│                   │ prototypes           │                         │
└───────────────────┴──────────────────────┴─────────────────────────┘
```

### When PostgreSQL is the better choice

- Data is **relational by nature**: users have orders, orders have items, items reference products.
  Almost every business app looks like this.
- **Correctness matters**: money, stock levels, bookings, permissions. You want the database to
  refuse bad data, not trust every code path to validate it.
- You need **reports and ad-hoc questions**: "revenue per category per month for active customers"
  is one SQL query.
- You need **multi-row, multi-table transactions** as an everyday tool.
- You want **one database that can also do JSON, full-text search, geospatial and vectors**
  instead of running four systems.

### When MongoDB can still be a fine choice

- Each record is naturally one self-contained document, read and written as a whole, with few
  relationships (for example a CMS page with arbitrary blocks, or raw event payloads).
- Shapes vary wildly between records and you rarely query across them.
- You need built-in automatic sharding across many machines from day one (rare for most apps).

> 🏭 **In production:** many teams now default to PostgreSQL and use a `jsonb` column for the
> small part of the data that truly is schemaless. You get document flexibility where you need it,
> and relational guarantees everywhere else. Chapter 10 covers this in depth.

---

## 1.3 Relational database fundamentals

🟢 **Essential**

### The relational model in plain English

The **relational model** (proposed by Edgar F. Codd at IBM in 1970) says: store data as a set of
**tables**, where each table describes one kind of thing, each row is one instance of that thing,
and tables are connected by matching values.

```text
┌──────────────┬─────────────┬────────────────────┬──────────────────┐
│ Term         │ Formal term │ Meaning            │ Example          │
│ (everyday)   │             │                    │                  │
╞══════════════╪═════════════╪════════════════════╪══════════════════╡
│ Table        │ Relation    │ A set of rows that │ users            │
│              │             │ all describe the   │                  │
│              │             │ same kind of thing │                  │
├──────────────┼─────────────┼────────────────────┼──────────────────┤
│ Row          │ Tuple /     │ One instance       │ The user Asha    │
│              │ record      │                    │ Rao              │
├──────────────┼─────────────┼────────────────────┼──────────────────┤
│ Column       │ Attribute / │ One property every │ email            │
│              │ field       │ row has            │                  │
├──────────────┼─────────────┼────────────────────┼──────────────────┤
│ Data type    │ Domain      │ Allowed values for │ text, integer,   │
│              │             │ a column           │ date             │
├──────────────┼─────────────┼────────────────────┼──────────────────┤
│ Primary key  │ Primary key │ Column(s) that     │ users.id         │
│              │             │ uniquely identify  │                  │
│              │             │ each row           │                  │
├──────────────┼─────────────┼────────────────────┼──────────────────┤
│ Foreign key  │ Foreign key │ Column that points │ orders.user_id   │
│              │             │ at a primary key   │                  │
│              │             │ in another table   │                  │
├──────────────┼─────────────┼────────────────────┼──────────────────┤
│ Schema       │ Schema      │ The structure:     │ The ER diagram   │
│ (design)     │             │ tables, columns,   │ of your app      │
│              │             │ types, rules       │                  │
└──────────────┴─────────────┴────────────────────┴──────────────────┘
```

### A tiny example

`users` table:

```text
 id | email            | full_name
----+------------------+------------
  1 | asha@example.com | Asha Rao
  2 | ben@example.com  | Ben Carter
```

`orders` table:

```text
 id | user_id | total
----+---------+--------
 10 |       1 |  49.99
 11 |       1 | 120.00
 12 |       2 |  15.50
```

`orders.user_id` is a **foreign key**: the value `1` means "this order belongs to the user whose
`id` is 1". To answer "show each order with the customer's name", you **join** the two tables on
`orders.user_id = users.id`. The database does this matching for you, efficiently.

### Three ideas that make relational databases different

1. **Each fact is stored once.** The user's name lives in `users` only. This is called
   **normalization** (chapter 4). Updates are simple and nothing goes out of sync.
2. **The database enforces the rules.** If you try to create an order for user `999` and no such
   user exists, PostgreSQL refuses. In MongoDB, nothing stops you unless your code checks.
3. **You describe *what* you want, not *how* to get it.** SQL is **declarative**. You say "orders
   with their customer names, newest first"; the **query planner** decides which index to use,
   which table to read first, and how to join them.

```mermaid
flowchart LR
    A["You write SQL<br/>(what you want)"] --> B["Planner chooses a plan<br/>(how to get it)"]
    B --> C["Executor runs the plan<br/>reads tables / indexes"]
    C --> D["Rows returned<br/>to your app"]
```

### Rows have no guaranteed order

A table is a **set**, not a list. If you `SELECT * FROM users` without `ORDER BY`, PostgreSQL
returns rows in whatever order is cheapest. It often *looks* like insertion order on a small
table, but this changes after updates, deletes, or when the plan changes.

> ⚠️ **Common mistake:** relying on the default order for pagination or "latest item" logic.
> Always write `ORDER BY` when order matters. (MongoDB has the same rule with natural order, but
> it is easier to forget in SQL.)

---

## 1.4 SQL fundamentals

🟢 **Essential**

### What SQL is

**SQL** (say "S-Q-L" or "sequel") is the standard language for relational databases. The same core
SQL works in PostgreSQL, MySQL, SQL Server, Oracle and SQLite, with each adding its own extras.
Learning SQL well is a skill that stays useful for your whole career.

### The four families of SQL commands

```text
┌─────────┬──────────────────┬──────────────────────┬────────────────┐
│ Family  │ Stands for       │ Purpose              │ Main commands  │
╞═════════╪══════════════════╪══════════════════════╪════════════════╡
│ DDL     │ Data Definition  │ Create and change    │ CREATE, ALTER, │
│         │ Language         │ the structure        │ DROP, TRUNCATE │
├─────────┼──────────────────┼──────────────────────┼────────────────┤
│ DML     │ Data             │ Read and change the  │ SELECT,        │
│         │ Manipulation     │ data                 │ INSERT,        │
│         │ Language         │                      │ UPDATE, DELETE │
├─────────┼──────────────────┼──────────────────────┼────────────────┤
│ DCL     │ Data Control     │ Control who can do   │ GRANT, REVOKE  │
│         │ Language         │ what                 │                │
├─────────┼──────────────────┼──────────────────────┼────────────────┤
│ TCL     │ Transaction      │ Group statements     │ BEGIN, COMMIT, │
│         │ Control Language │ into all-or-nothing  │ ROLLBACK,      │
│         │                  │ units                │ SAVEPOINT      │
└─────────┴──────────────────┴──────────────────────┴────────────────┘
```

🍃 **MongoDB mapping:** `db.createCollection()` ≈ DDL, `find/insertOne/updateMany/deleteOne`
≈ DML, `db.createUser/grantRolesToUser` ≈ DCL, `session.startTransaction()` ≈ TCL.

### Anatomy of a SQL statement

```sql
SELECT full_name, email          -- which columns to return
FROM users                       -- which table to read
WHERE is_active = true           -- which rows to keep
ORDER BY full_name               -- how to sort the result
LIMIT 10;                        -- how many rows at most
```

Rules to know from day one:

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Rule                  │ Detail                                     │
╞═══════════════════════╪════════════════════════════════════════════╡
│ Statements end with ; │ psql waits for the semicolon before        │
│                       │ running anything. Node.js drivers do not   │
│                       │ need it for a single statement             │
├───────────────────────┼────────────────────────────────────────────┤
│ Keywords are          │ SELECT, select and Select are the same.    │
│ case-insensitive      │ Convention: keywords in UPPERCASE          │
├───────────────────────┼────────────────────────────────────────────┤
│ Single quotes =       │ 'Asha Rao' is text. Use '' to put a quote  │
│ string values         │ inside: 'O''Brien'                         │
├───────────────────────┼────────────────────────────────────────────┤
│ Double quotes =       │ "users" is a table or column name, never a │
│ identifiers           │ string (see 1.13)                          │
├───────────────────────┼────────────────────────────────────────────┤
│ Comments              │ -- single line, or /* multi-line */        │
├───────────────────────┼────────────────────────────────────────────┤
│ Whitespace is free    │ Line breaks and indentation are ignored;   │
│                       │ use them for readability                   │
└───────────────────────┴────────────────────────────────────────────┘
```

⚠️ **The single-quote rule surprises every JavaScript developer.** In JS, `'a'` and `"a"` are
the same. In SQL, `WHERE name = "Asha"` means "where column name equals column Asha", and fails
with `column "Asha" does not exist`.

### SQL in MongoDB terms

```js
// MongoDB
db.users.find({ is_active: true }, { full_name: 1, email: 1 })
        .sort({ full_name: 1 })
        .limit(10);
```

```sql
-- PostgreSQL
SELECT full_name, email
FROM users
WHERE is_active = true
ORDER BY full_name
LIMIT 10;
```

Chapter 2 teaches every clause in depth. For now, recognize the shape.

---

## 1.5 PostgreSQL architecture

🟢 **Essential** (overview) · 🔵 **Optional** (internals details)

You do not need to know PostgreSQL's internals to write queries, but a basic picture explains many
production behaviours you **will** meet: why connections are expensive, why you need a connection
pool, why a table grows after many updates, and why committed data survives a crash.

### The big picture

```mermaid
flowchart TB
    subgraph Clients
        A1["Node.js app<br/>(pg pool)"]
        A2["psql"]
        A3["pgAdmin / DBeaver"]
    end
    subgraph Server["PostgreSQL server (one machine or container)"]
        PM["postmaster<br/>(main process, listens on port 5432)"]
        B1["backend process<br/>(client 1)"]
        B2["backend process<br/>(client 2)"]
        B3["backend process<br/>(client 3)"]
        subgraph Mem["Shared memory"]
            SB["shared buffers<br/>(cache of data pages)"]
            WB["WAL buffers"]
        end
        subgraph BG["Background processes"]
            W["WAL writer"]
            C["checkpointer"]
            BW["background writer"]
            AV["autovacuum launcher + workers"]
        end
        subgraph Disk["Data directory on disk"]
            DF["data files<br/>(tables + indexes)"]
            WAL["WAL files<br/>(pg_wal)"]
        end
    end
    A1 --> PM
    A2 --> PM
    A3 --> PM
    PM -. "forks one per connection" .-> B1
    PM -.-> B2
    PM -.-> B3
    B1 <--> SB
    B2 <--> SB
    B3 <--> SB
    B1 --> WB
    WB --> W --> WAL
    SB --> BW --> DF
    C --> DF
    AV --> SB
```

### The components, one by one

```text
┌───────────────┬───────────────────────────┬────────────────────────┐
│ Component     │ What it does              │ Why you care as an app │
│               │                           │ developer              │
╞═══════════════╪═══════════════════════════╪════════════════════════╡
│ Postmaster    │ The main server process.  │ Explains why           │
│               │ Listens on port 5432 and  │ connecting is          │
│               │ starts a new backend      │ relatively slow (tens  │
│               │ process for every new     │ of ms)                 │
│               │ connection                │                        │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Backend       │ One OS process per client │ Each connection costs  │
│ process       │ connection. Parses, plans │ memory (several MB).   │
│               │ and runs that client's    │ 1,000 idle connections │
│               │ queries                   │ hurt. Use a pool (ch   │
│               │                           │ 12, 13)                │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Shared        │ A shared in-memory cache  │ Hot data served from   │
│ buffers       │ of 8 KB data pages.       │ memory is fast; a cold │
│               │ Default 128MB; production │ cache makes the first  │
│               │ often ~25% of RAM         │ queries slow           │
├───────────────┼───────────────────────────┼────────────────────────┤
│ WAL           │ Every change is first     │ This is how committed  │
│ (write-ahead  │ written to a sequential   │ data survives crashes; │
│ log)          │ log on disk before the    │ it also powers         │
│               │ data files are updated    │ replication and        │
│               │                           │ point-in-time backups  │
│               │                           │ (ch 15, 16)            │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Checkpointer  │ Periodically flushes      │ Large write bursts can │
│               │ dirty pages from memory   │ cause periodic I/O     │
│               │ to data files             │ spikes                 │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Background    │ Writes dirty pages in the │ Smoother performance   │
│ writer        │ background so backends    │                        │
│               │ rarely have to            │                        │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Autovacuum    │ Cleans up dead row        │ If it falls behind,    │
│               │ versions left by UPDATE   │ tables bloat and       │
│               │ and DELETE, and refreshes │ queries slow down (ch  │
│               │ planner statistics        │ 12)                    │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Data          │ Folder holding all data   │ Back it up correctly,  │
│ directory     │ files, WAL and config     │ never edit its files   │
│               │ (postgresql.conf,         │ by hand                │
│               │ pg_hba.conf)              │                        │
└───────────────┴───────────────────────────┴────────────────────────┘
```

### Process-per-connection: the most important architecture fact

MongoDB handles connections with **threads** inside one process. PostgreSQL forks a **whole OS
process** for every connection. That is robust (one crashing backend cannot corrupt others) but it
costs memory and startup time.

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Consequence              │ What to do                              │
╞══════════════════════════╪═════════════════════════════════════════╡
│ Opening a connection     │ Never open a connection per HTTP        │
│ takes ~5-50 ms           │ request; reuse connections from a pool  │
├──────────────────────────┼─────────────────────────────────────────┤
│ Each connection uses     │ Keep pool sizes small (often 10-20 per  │
│ memory even when idle    │ app instance)                           │
├──────────────────────────┼─────────────────────────────────────────┤
│ max_connections defaults │ Serverless functions and many app       │
│ to 100                   │ replicas can exhaust it; use PgBouncer  │
│                          │ or a managed pooler (ch 12)             │
└──────────────────────────┴─────────────────────────────────────────┘
```

### MVCC: how PostgreSQL handles updates

🟡 **Important**

PostgreSQL uses **MVCC** (Multi-Version Concurrency Control). An `UPDATE` does not overwrite the
row in place. It writes a **new version** of the row and marks the old version as dead (once no
running transaction needs it anymore).

```mermaid
sequenceDiagram
    participant T1 as Transaction A (reader)
    participant DB as Table "users"
    participant T2 as Transaction B (writer)
    T1->>DB: SELECT email WHERE id = 1
    DB-->>T1: asha@old.com (version 1)
    T2->>DB: UPDATE email = 'asha@new.com' WHERE id = 1
    Note over DB: version 1 kept for A<br/>version 2 created for B
    T1->>DB: SELECT again (same snapshot)
    DB-->>T1: still asha@old.com
    T2->>DB: COMMIT
    Note over DB: later: autovacuum removes<br/>version 1 when nobody needs it
```

Why this matters to you:

- **Readers never block writers, and writers never block readers.** A long report query does not
  freeze your checkout endpoint.
- **Updates and deletes leave dead rows behind.** `VACUUM` (usually autovacuum) reclaims them.
  Tables that are updated constantly need healthy autovacuum (chapter 12).
- Transactions see a consistent **snapshot** of the data (chapter 9).

### Life of a query

When your Node.js code runs `pool.query('SELECT ... WHERE id = $1', [42])`:

```mermaid
flowchart LR
    A["1. Parser<br/>checks syntax,<br/>builds a parse tree"] --> B["2. Analyzer<br/>resolves table/column<br/>names and types"]
    B --> C["3. Rewriter<br/>expands views<br/>and rules"]
    C --> D["4. Planner / optimizer<br/>estimates costs,<br/>picks the cheapest plan"]
    D --> E["5. Executor<br/>reads pages from cache<br/>or disk, returns rows"]
```

```text
┌──────────┬─────────────────────────────────────────────────────────┐
│ Stage    │ Example of an error raised here                         │
╞══════════╪═════════════════════════════════════════════════════════╡
│ Parser   │ syntax error at or near "FORM" (you typed FORM instead  │
│          │ of FROM)                                                │
├──────────┼─────────────────────────────────────────────────────────┤
│ Analyzer │ column "emial" does not exist / relation "user" does    │
│          │ not exist                                               │
├──────────┼─────────────────────────────────────────────────────────┤
│ Planner  │ (rarely errors; this is where a bad plan makes a query  │
│          │ slow)                                                   │
├──────────┼─────────────────────────────────────────────────────────┤
│ Executor │ duplicate key value violates unique constraint /        │
│          │ division by zero                                        │
└──────────┴─────────────────────────────────────────────────────────┘
```

You will look inside step 4 with `EXPLAIN` in chapter 12.

### Commit and durability, in one picture

```mermaid
sequenceDiagram
    participant App
    participant Backend as Backend process
    participant WAL as WAL on disk
    participant Data as Data files
    App->>Backend: INSERT INTO orders ...
    Backend->>Backend: change page in shared buffers
    Backend->>WAL: append WAL record
    App->>Backend: COMMIT
    Backend->>WAL: flush (fsync) WAL to disk
    Backend-->>App: COMMIT OK
    Note over Data: data files updated later<br/>by checkpointer / bg writer
    Note over WAL,Data: after a crash, PostgreSQL replays<br/>the WAL to rebuild missing changes
```

The key idea: **"COMMIT OK" means the change is safely in the WAL on disk.** Even if the server
loses power one millisecond later, the change is recovered on restart.

---

## 1.6 Installation and setup

🟢 **Essential**

### Options at a glance

```text
┌────────────────┬───────────────┬───────────────┬───────────────────┐
│ Option         │ Best for      │ Pros          │ Cons              │
╞════════════════╪═══════════════╪═══════════════╪═══════════════════╡
│ Docker         │ Local         │ Clean,        │ Need Docker       │
│                │ development,  │ versioned,    │ installed         │
│                │ learning      │ one command   │                   │
│                │               │ to delete,    │                   │
│                │               │ matches       │                   │
│                │               │ production    │                   │
│                │               │ version       │                   │
├────────────────┼───────────────┼───────────────┼───────────────────┤
│ Native install │ Daily local   │ Fast, always  │ Version upgrades  │
│                │ dev without   │ running       │ are more work     │
│                │ Docker        │               │                   │
├────────────────┼───────────────┼───────────────┼───────────────────┤
│ Managed cloud  │ Staging and   │ Backups,      │ Costs money; less │
│ (RDS, Cloud    │ production    │ replicas,     │ low-level control │
│ SQL, Supabase, │               │ patching      │                   │
│ Neon)          │               │ handled for   │                   │
│                │               │ you           │                   │
├────────────────┼───────────────┼───────────────┼───────────────────┤
│ Postgres.app / │ macOS /       │ GUI, simple   │ Platform-specific │
│ EDB installer  │ Windows       │               │                   │
│                │ beginners     │               │                   │
└────────────────┴───────────────┴───────────────┴───────────────────┘
```

**Recommendation:** Docker for development (see [00-README.md § 6](00-README.md#6-set-up-a-practice-environment-5-minutes)),
a managed service for production. Use the **same major version** in both.

### Docker with docker-compose (typical project setup)

Put this in your project as `docker-compose.yml` so every developer gets the same database:

```yaml
services:
  db:
    image: postgres:17
    container_name: myapp-db
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: app_dev_password
      POSTGRES_DB: myapp_dev
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d myapp_dev"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  pgdata:
```

```bash
docker compose up -d                                 # start
docker compose exec db psql -U app -d myapp_dev      # open psql
docker compose down                                  # stop (data kept)
docker compose down -v                               # stop and DELETE data
```

> ⚠️ **Data persistence:** `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB` are applied
> **only the first time**, when the volume is empty. Changing them later does nothing until you
> delete the volume (`docker compose down -v`). This confuses almost everyone once.

### Native install

**Ubuntu / Debian** (official PostgreSQL repository, gives you the latest version):

```bash
sudo apt install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh   # adds the official repo
sudo apt install -y postgresql-17
sudo systemctl status postgresql                                # check it is running

# The installer creates an OS user and a database superuser both named "postgres"
sudo -u postgres psql
```

**macOS (Homebrew):**

```bash
brew install postgresql@17
brew services start postgresql@17
psql postgres          # Homebrew creates a superuser named after your macOS user
```

**Windows:** use the EDB installer from <https://www.postgresql.org/download/windows/>, which
installs the server, psql and pgAdmin. Or use Docker Desktop / WSL2 and follow the Linux steps.

### Create your own login role and database (native installs)

On a native install you start as the `postgres` superuser. Create a normal user for your app
right away; do not build an app on the superuser.

```sql
-- run as postgres
CREATE ROLE app_user WITH LOGIN PASSWORD 'change_me';
CREATE DATABASE myapp_dev OWNER app_user;
```

Roles and permissions are explained properly in chapter 15.

### Connecting: the connection string

Every client (psql, Node.js, Prisma, GUI tools) accepts a **connection URI**:

```text
postgresql://USER:PASSWORD@HOST:PORT/DATABASE?OPTIONS

postgresql://app:app_dev_password@localhost:5432/myapp_dev
postgresql://app:secret@db.example.com:5432/myapp?sslmode=require
```

```text
┌──────────────┬──────────────────────┬──────────────────────────────┐
│ Part         │ Example              │ Notes                        │
╞══════════════╪══════════════════════╪══════════════════════════════╡
│ Scheme       │ postgresql://        │ postgres:// also works       │
├──────────────┼──────────────────────┼──────────────────────────────┤
│ User and     │ app:app_dev_password │ URL-encode special           │
│ password     │                      │ characters (@ becomes %40)   │
├──────────────┼──────────────────────┼──────────────────────────────┤
│ Host         │ localhost            │ Container name (db) when     │
│              │                      │ connecting from another      │
│              │                      │ container                    │
├──────────────┼──────────────────────┼──────────────────────────────┤
│ Port         │ 5432                 │ The default PostgreSQL port  │
├──────────────┼──────────────────────┼──────────────────────────────┤
│ Database     │ myapp_dev            │ You connect to exactly one   │
│              │                      │ database                     │
├──────────────┼──────────────────────┼──────────────────────────────┤
│ Options      │ ?sslmode=require     │ Always require SSL to cloud  │
│              │                      │ databases                    │
└──────────────┴──────────────────────┴──────────────────────────────┘
```

```bash
psql "postgresql://app:app_dev_password@localhost:5432/myapp_dev"
```

🍃 Same idea as `mongodb://user:pass@host:27017/db`. In your Node.js app it goes in an
environment variable, usually `DATABASE_URL`.

### GUI tools

```text
┌────────────────┬────────────────┬──────────────────────────────────┐
│ Tool           │ Cost           │ Notes                            │
╞════════════════╪════════════════╪══════════════════════════════════╡
│ pgAdmin        │ Free           │ Official PostgreSQL GUI;         │
│                │                │ full-featured, a bit heavy       │
├────────────────┼────────────────┼──────────────────────────────────┤
│ DBeaver        │ Free           │ Works with every database; great │
│                │ (Community)    │ ER diagram view                  │
├────────────────┼────────────────┼──────────────────────────────────┤
│ TablePlus      │ Free tier /    │ Fast, clean; popular with web    │
│                │ paid           │ developers                       │
├────────────────┼────────────────┼──────────────────────────────────┤
│ DataGrip       │ Paid           │ JetBrains IDE for databases;     │
│                │                │ excellent autocompletion         │
├────────────────┼────────────────┼──────────────────────────────────┤
│ VS Code        │ Free           │ e.g. the official "PostgreSQL"   │
│ extensions     │                │ extension by Microsoft           │
└────────────────┴────────────────┴──────────────────────────────────┘
```

Use a GUI to browse data, but **learn psql**: it is available on every server, in every
container, and in every incident.

---

## 1.7 psql: the command-line client

🟢 **Essential**

`psql` is PostgreSQL's interactive terminal (like `mongosh`). It understands two kinds of input:

1. **SQL statements**, sent to the server. They end with `;`.
2. **Meta-commands**, handled by psql itself. They start with `\` and need no `;`.

### The meta-commands you will use every day

```text
┌──────────────┬──────────────────────────────┬──────────────────────┐
│ Command      │ What it does                 │ MongoDB equivalent   │
╞══════════════╪══════════════════════════════╪══════════════════════╡
│ \l           │ List databases               │ show dbs             │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \c dbname    │ Connect to another database  │ use dbname           │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \dn          │ List schemas                 │ (none)               │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \dt          │ List tables in the search    │ show collections     │
│              │ path                         │                      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \dt          │ List tables in schema        │ (none)               │
│ billing.*    │ billing                      │                      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \d users     │ Describe a table: columns,   │ (none)               │
│              │ types, indexes, keys         │                      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \d+ users    │ Describe with extra details  │ (none)               │
│              │ (size, comments)             │                      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \di          │ List indexes                 │ db.coll.getIndexes() │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \du          │ List roles (users)           │ show users           │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \df          │ List functions               │ (none)               │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \x           │ Toggle expanded display (one │ (none)               │
│              │ column per line)             │                      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \timing      │ Show how long each query     │ (none)               │
│              │ takes                        │                      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \i file.sql  │ Run SQL from a file          │ load('file.js')      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \e           │ Open the last query in your  │ (none)               │
│              │ editor                       │                      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \?           │ Help on meta-commands        │ help                 │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \h CREATE    │ Help on a SQL command's      │ (none)               │
│ TABLE        │ syntax                       │                      │
├──────────────┼──────────────────────────────┼──────────────────────┤
│ \q           │ Quit                         │ exit                 │
└──────────────┴──────────────────────────────┴──────────────────────┘
```

### Your first commands

```sql
SELECT version();
```

```text
                                 version
------------------------------------------------------------------------
 PostgreSQL 17.12 (Debian 17.12-1.pgdg13+1) on x86_64-pc-linux-gnu, ...
(1 row)
```

```sql
SELECT current_database(), current_user, current_schema();
```

```text
 current_database | current_user | current_schema
------------------+--------------+----------------
 postgres         | postgres     | public
(1 row)
```

`SELECT` works without a table: it simply evaluates expressions. This is handy for testing
functions and casts.

### Useful psql habits

- Turn on `\timing` while learning performance; every result then shows `Time: 0.512 ms`.
- Use `\x auto` so wide rows switch to vertical display automatically.
- Put favourite settings in `~/.psqlrc`:

```text
\set QUIET 1
\timing on
\x auto
\pset null '(null)'
\set QUIET 0
```

`\pset null '(null)'` makes NULL values visible. By default psql prints NULL as an empty cell,
which looks exactly like an empty string `''`.

- If psql shows `learn-#` or `learn(#` instead of `learn=#`, it is waiting for you to finish
  a statement (missing `;` or an unclosed parenthesis/quote). Type `;` or press `Ctrl+C`.

---

## 1.8 The object hierarchy: cluster, database, schema, table

🟢 **Essential**

PostgreSQL organizes everything in a strict hierarchy:

```mermaid
flowchart TD
    CL["Cluster<br/>(one running PostgreSQL server)"]
    CL --> R["Roles (users)<br/>shared by all databases"]
    CL --> DB1["Database: shop_dev"]
    CL --> DB2["Database: analytics"]
    CL --> DB3["Database: postgres<br/>(default maintenance DB)"]
    DB1 --> S1["Schema: public"]
    DB1 --> S2["Schema: billing"]
    S1 --> T1["Table: users"]
    S1 --> T2["Table: products"]
    S1 --> V1["View, index, function,<br/>sequence, type ..."]
    S2 --> T3["Table: invoices"]
    T1 --> C1["Columns: id, email, full_name"]
    T1 --> RW["Rows: 1 per user"]
```

```text
┌───────────┬──────────────────────┬──────────────┬──────────────────┐
│ Level     │ What it is           │ Analogy      │ Full name of a   │
│           │                      │              │ table            │
╞═══════════╪══════════════════════╪══════════════╪══════════════════╡
│ Cluster   │ One PostgreSQL       │ The whole    │ -                │
│           │ server instance with │ building     │                  │
│           │ one data directory   │              │                  │
├───────────┼──────────────────────┼──────────────┼──────────────────┤
│ Database  │ An isolated          │ An apartment │ shop_dev         │
│           │ container of         │              │                  │
│           │ schemas. A           │              │                  │
│           │ connection sees one  │              │                  │
│           │ database only        │              │                  │
├───────────┼──────────────────────┼──────────────┼──────────────────┤
│ Schema    │ A namespace inside a │ A room in    │ shop_dev.billing │
│           │ database. Tables in  │ the          │                  │
│           │ different schemas    │ apartment    │                  │
│           │ can join freely      │              │                  │
├───────────┼──────────────────────┼──────────────┼──────────────────┤
│ Table     │ Holds rows of one    │ A filing     │ billing.invoices │
│           │ kind of thing        │ cabinet in   │                  │
│           │                      │ the room     │                  │
├───────────┼──────────────────────┼──────────────┼──────────────────┤
│ Row /     │ One record / one     │ One file /   │ -                │
│ column    │ property             │ one field on │                  │
│           │                      │ it           │                  │
└───────────┴──────────────────────┴──────────────┴──────────────────┘
```

🍃 **MongoDB comparison:** MongoDB has cluster → database → collection. PostgreSQL adds the
**schema** layer between database and table. The biggest practical difference: in PostgreSQL
**you cannot query across databases** in one query, but you **can** join across schemas.

---

## 1.9 Databases

🟢 **Essential**

### Syntax

```sql
CREATE DATABASE database_name
    [ OWNER role_name ]
    [ ENCODING 'UTF8' ]
    [ TEMPLATE template0 ];

DROP DATABASE [ IF EXISTS ] database_name;
```

Square brackets mean "optional". You will almost always just write:

```sql
CREATE DATABASE shop_dev;
```

```text
CREATE DATABASE
```

psql prints the **command tag** (`CREATE DATABASE`) to confirm success. Now connect to it:

```sql
\c shop_dev
```

```text
You are now connected to database "shop_dev" as user "postgres".
```

### The databases that already exist

```sql
\l
```

```text
   Name    |  Owner   | Encoding | Locale Provider |  Collate   | ...
-----------+----------+----------+-----------------+------------+----
 postgres  | postgres | UTF8     | libc            | en_US.utf8 | ...
 shop_dev  | postgres | UTF8     | libc            | en_US.utf8 | ...
 template0 | postgres | UTF8     | libc            | en_US.utf8 | ...
 template1 | postgres | UTF8     | libc            | en_US.utf8 | ...
(4 rows)
```

```text
┌───────────┬────────────────────────────────────────────────────────┐
│ Database  │ Purpose                                                │
╞═══════════╪════════════════════════════════════════════════════════╡
│ postgres  │ An empty default database to connect to for admin      │
│           │ work. Do not put app data here                         │
├───────────┼────────────────────────────────────────────────────────┤
│ template1 │ Every new database is a copy of template1. Anything    │
│           │ you add to it appears in future databases              │
├───────────┼────────────────────────────────────────────────────────┤
│ template0 │ A pristine, never-modified template, used for restores │
│           │ and special encodings                                  │
└───────────┴────────────────────────────────────────────────────────┘
```

### How many databases should an application use?

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Situation                 │ Recommendation                         │
╞═══════════════════════════╪════════════════════════════════════════╡
│ One application           │ One database per environment:          │
│                           │ myapp_dev, myapp_test, myapp_prod      │
│                           │ (prod on its own server)               │
├───────────────────────────┼────────────────────────────────────────┤
│ Separate areas inside one │ One database, several schemas, so you  │
│ app (billing, auth,       │ can still JOIN across them             │
│ catalog)                  │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ Truly separate services   │ Separate databases (or separate        │
│ that never join data      │ servers)                               │
├───────────────────────────┼────────────────────────────────────────┤
│ Automated tests           │ A dedicated test database, reset       │
│                           │ before each run                        │
└───────────────────────────┴────────────────────────────────────────┘
```

⚠️ `DROP DATABASE` deletes everything in it, instantly, with no undo and no "are you sure"
prompt. You cannot drop the database you are currently connected to, and it fails if other
sessions are connected (use `DROP DATABASE name WITH (FORCE)` in PostgreSQL 13+ to disconnect
them, only in development).

---

## 1.10 Schemas

🟢 **Essential**

### What a schema is

A **schema** is a named namespace inside a database that holds tables, views, functions, types
and other objects. It is like a folder: two tables can have the same name if they are in
different schemas (`public.users` and `audit.users`).

> **Naming confusion alert:** "schema" means two different things.
> 1. A **namespace object** (`CREATE SCHEMA billing`) — this section.
> 2. The **design** of your database (tables, columns, relationships), as in "the schema of our
>    app" or a "Prisma schema". Context tells you which one is meant.

### The `public` schema and `search_path`

Every new database has a schema called **`public`**. When you write a table name without a
schema, PostgreSQL looks for it in the schemas listed in **`search_path`**:

```sql
SHOW search_path;
```

```text
   search_path
-----------------
 "$user", public
(1 row)
```

This means: first look in a schema named after the current user (if one exists), then in
`public`. So `SELECT * FROM users` really means `SELECT * FROM public.users`.

### Creating and using a schema

```sql
CREATE SCHEMA billing;

CREATE TABLE billing.invoices (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint        NOT NULL REFERENCES public.users(id),
    amount      numeric(10,2) NOT NULL CHECK (amount >= 0),
    issued_on   date          NOT NULL DEFAULT current_date
);
```

(This needs the `users` table from section 1.11 to exist first; the full script is in 1.14.)

Notice that `billing.invoices` references `public.users`: **cross-schema foreign keys and joins
work normally**.

Because `billing` is not in the search path, the short name fails:

```sql
SELECT * FROM invoices;
```

```text
ERROR:  relation "invoices" does not exist
LINE 1: SELECT * FROM invoices;
                      ^
```

Either qualify the name (`billing.invoices`) or add the schema to the search path for this
session:

```sql
SET search_path TO public, billing;
SELECT count(*) FROM invoices;     -- now works
RESET search_path;                 -- back to the default
```

### When to use schemas

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Use case                  │ Example                                │
╞═══════════════════════════╪════════════════════════════════════════╡
│ Group a large app by      │ auth, billing, catalog, analytics      │
│ domain                    │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ Separate app tables from  │ public for the app, audit for audit    │
│ tooling                   │ logs, extensions for extensions        │
├───────────────────────────┼────────────────────────────────────────┤
│ Multi-tenant SaaS (schema │ tenant_acme, tenant_globex. Works for  │
│ per tenant)               │ tens to hundreds of tenants; painful   │
│                           │ at thousands                           │
├───────────────────────────┼────────────────────────────────────────┤
│ Give a team read access   │ GRANT USAGE ON SCHEMA analytics TO     │
│ to just part of the data  │ reporting_role                         │
└───────────────────────────┴────────────────────────────────────────┘
```

For a small or medium app, **using only `public` is perfectly normal**. Add schemas when they
remove real confusion, not by default.

> 🏭 **In production:** always qualify schema names in migrations and in code that touches
> non-public schemas. Relying on a session's `search_path` is a common source of "works on my
> machine" bugs, and is also a security concern (chapter 16).

---

## 1.11 Tables, rows and columns

🟢 **Essential**

### Creating a table

```sql
CREATE TABLE [ IF NOT EXISTS ] table_name (
    column_name  data_type  [ column_constraints ],
    ...
    [ table_constraints ]
);
```

A realistic `users` table:

```sql
CREATE TABLE users (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL UNIQUE,
    full_name   text        NOT NULL,
    is_active   boolean     NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);
```

Line by line:

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Part                   │ Meaning                                   │
╞════════════════════════╪═══════════════════════════════════════════╡
│ id bigint              │ A 64-bit integer column named id          │
├────────────────────────┼───────────────────────────────────────────┤
│ GENERATED ALWAYS AS    │ PostgreSQL generates 1, 2, 3...           │
│ IDENTITY               │ automatically (like auto-increment; ch 09 │
│                        │ covers it fully)                          │
├────────────────────────┼───────────────────────────────────────────┤
│ PRIMARY KEY            │ id is unique and never NULL; PostgreSQL   │
│                        │ builds an index on it automatically       │
├────────────────────────┼───────────────────────────────────────────┤
│ email text NOT NULL    │ Text of any length, required, and no two  │
│ UNIQUE                 │ rows may share it (also creates an index) │
├────────────────────────┼───────────────────────────────────────────┤
│ is_active boolean NOT  │ true/false, required; if you do not       │
│ NULL DEFAULT true      │ supply it, it becomes true                │
├────────────────────────┼───────────────────────────────────────────┤
│ created_at timestamptz │ A timestamp with time zone, set to the    │
│ DEFAULT now()          │ current time on insert                    │
└────────────────────────┴───────────────────────────────────────────┘
```

### Inspecting a table

```sql
\d users
```

```text
                          Table "public.users"
   Column   |           Type           | Nullable |           Default
------------+--------------------------+----------+------------------------------
 id         | bigint                   | not null | generated always as identity
 email      | text                     | not null |
 full_name  | text                     | not null |
 is_active  | boolean                  | not null | true
 created_at | timestamp with time zone | not null | now()
Indexes:
    "users_pkey" PRIMARY KEY, btree (id)
    "users_email_key" UNIQUE CONSTRAINT, btree (email)
```

(The empty `Collation` column is removed here to save width.) Note that PostgreSQL named the
indexes for you: `users_pkey` and `users_email_key`. These names appear in error messages.

### Inserting rows

```sql
INSERT INTO users (email, full_name) VALUES
    ('asha@example.com',  'Asha Rao'),
    ('ben@example.com',   'Ben Carter'),
    ('chen@example.com',  'Chen Li');
```

```text
INSERT 0 3
```

`INSERT 0 3` means "3 rows inserted" (the `0` is a historical leftover; ignore it). We did not
supply `id`, `is_active` or `created_at`, so their defaults were used.

`RETURNING` gives you back the inserted row, including generated values. This is how your API
gets the new ID without a second query:

```sql
INSERT INTO users (email, full_name, is_active)
VALUES ('dina@example.com', 'Dina Shah', false)
RETURNING id, email, is_active;
```

```text
 id |      email       | is_active
----+------------------+-----------
  4 | dina@example.com | f
(1 row)

INSERT 0 1
```

psql shows booleans as `t` and `f`. Node.js receives real `true`/`false`.

🍃 **MongoDB:** `insertOne()` returns `insertedId`. In PostgreSQL, `RETURNING` can return any
columns, from `INSERT`, `UPDATE` and `DELETE`.

### Reading rows

```sql
SELECT id, email, full_name, is_active FROM users;
```

```text
 id |      email       | full_name  | is_active
----+------------------+------------+-----------
  1 | asha@example.com | Asha Rao   | t
  2 | ben@example.com  | Ben Carter | t
  3 | chen@example.com | Chen Li    | t
  4 | dina@example.com | Dina Shah  | f
(4 rows)
```

```sql
SELECT full_name FROM users WHERE is_active ORDER BY full_name;
```

```text
 full_name
------------
 Asha Rao
 Ben Carter
 Chen Li
(3 rows)
```

`WHERE is_active` is short for `WHERE is_active = true`.

### The database enforces your rules

This is the moment PostgreSQL starts to feel different from MongoDB. Try to break the rules:

```sql
-- Duplicate email
INSERT INTO users (email, full_name) VALUES ('asha@example.com', 'Another Asha');
```

```text
ERROR:  duplicate key value violates unique constraint "users_email_key"
DETAIL:  Key (email)=(asha@example.com) already exists.
```

```sql
-- Missing required column
INSERT INTO users (email) VALUES ('eve@example.com');
```

```text
ERROR:  null value in column "full_name" of relation "users" violates not-null constraint
DETAIL:  Failing row contains (6, eve@example.com, null, t, 2026-11-28 09:35:45.046713+00).
```

```sql
-- Trying to set an identity column by hand
INSERT INTO users (id, email, full_name) VALUES (100, 'x@example.com', 'X');
```

```text
ERROR:  cannot insert a non-DEFAULT value into column "id"
DETAIL:  Column "id" is an identity column defined as GENERATED ALWAYS.
HINT:  Use OVERRIDING SYSTEM VALUE to override.
```

Notice the failing row above got `id` **6**, not 5: the failed duplicate-email insert had already
used up 5. **Identity values are never reused, so gaps are normal.** Never use IDs to count rows
or assume they are consecutive.

Every error has a **SQLSTATE code** (for example `23505` = unique violation, `23502` = not-null
violation, `23503` = foreign-key violation). In Node.js you check `err.code === '23505'` to return
a friendly "email already registered" response (chapter 13).

### Changing a table: ALTER TABLE

```sql
ALTER TABLE users ADD COLUMN phone text;                    -- add a nullable column
ALTER TABLE users RENAME COLUMN full_name TO display_name;  -- rename a column
ALTER TABLE users ALTER COLUMN phone SET DEFAULT '';        -- change a default
ALTER TABLE users DROP COLUMN phone;                        -- remove a column (data is lost)
ALTER TABLE users RENAME TO app_users;                      -- rename the table
```

```text
┌──────────────────────┬───────────────────┬─────────────────────────┐
│ Operation            │ Fast on a big     │ Note                    │
│                      │ table?            │                         │
╞══════════════════════╪═══════════════════╪═════════════════════════╡
│ ADD COLUMN           │ Yes, instant      │ Only the catalog        │
│ (nullable, no        │                   │ changes                 │
│ default)             │                   │                         │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ ADD COLUMN ...       │ Yes (PostgreSQL   │ The default is stored   │
│ DEFAULT constant     │ 11+)              │ once, not written to    │
│                      │                   │ every row               │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ ADD COLUMN ... NOT   │ Fails if the      │ Add nullable, backfill, │
│ NULL without default │ table has rows    │ then SET NOT NULL       │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ DROP COLUMN          │ Yes, instant      │ Space is reclaimed      │
│                      │                   │ later                   │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ ALTER COLUMN TYPE    │ Often rewrites    │ Locks the table; plan   │
│                      │ the whole table   │ it carefully (ch 14)    │
├──────────────────────┼───────────────────┼─────────────────────────┤
│ RENAME               │ Yes, instant      │ But breaks any code     │
│                      │                   │ still using the old     │
│                      │                   │ name                    │
└──────────────────────┴───────────────────┴─────────────────────────┘
```

🍃 In MongoDB, "adding a field" needs no command at all. In PostgreSQL every structural change is
an explicit DDL statement, which is why teams manage them with **migrations** (chapter 14).

### Removing data and tables

```sql
TRUNCATE users;              -- delete ALL rows, very fast, keeps the table
DROP TABLE users;            -- delete the table and its data
DROP TABLE IF EXISTS users;  -- no error if it does not exist
```

Both commands fail if another table has a foreign key pointing at this one (here,
`billing.invoices` points at `users`). PostgreSQL protects your relationships:

```text
ERROR:  cannot truncate a table referenced in a foreign key constraint
DETAIL:  Table "invoices" references "users".
HINT:  Truncate table "invoices" at the same time, or use TRUNCATE ... CASCADE.

ERROR:  cannot drop table users because other objects depend on it
DETAIL:  constraint invoices_user_id_fkey on table billing.invoices depends on table users
HINT:  Use DROP ... CASCADE to drop the dependent objects too.
```

`TRUNCATE ... CASCADE` also empties every referencing table, and `DROP TABLE ... CASCADE` drops
the dependent constraints. Avoid `CASCADE` unless you know exactly what it will touch.

### Rows vs columns: thinking in sets

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ You think in MongoDB          │ You think in PostgreSQL            │
╞═══════════════════════════════╪════════════════════════════════════╡
│ Loop over documents and       │ One UPDATE statement changes every │
│ change each one               │ matching row at once               │
├───────────────────────────────┼────────────────────────────────────┤
│ Add fields to some documents  │ Every row has every column;        │
│ only                          │ missing values are NULL            │
├───────────────────────────────┼────────────────────────────────────┤
│ Fetch a document, then fetch  │ Fetch everything in one JOIN       │
│ related ones                  │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Arrays of sub-documents       │ A child table with one row per     │
│                               │ item                               │
└───────────────────────────────┴────────────────────────────────────┘
```

---

## 1.12 PostgreSQL data types (overview)

🟢 **Essential**

Every column has exactly one **data type**. The type decides what values are allowed, how much
space they take, which operators and functions work on them, and how they sort. PostgreSQL has
a very rich type system; chapter 3 covers each type in depth. This is the short list you need
now.

### The types you will use 95% of the time

```text
┌─────────────┬──────────────┬────────────────────┬──────────────────┐
│ Category    │ Type         │ Use for            │ Example value    │
╞═════════════╪══════════════╪════════════════════╪══════════════════╡
│ Integer     │ integer      │ Counts, small IDs; │ 42               │
│             │ (int, int4)  │ range about +/-    │                  │
│             │              │ 2.1 billion        │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Integer     │ bigint       │ Primary keys,      │ 9007199254740993 │
│             │ (int8)       │ foreign keys,      │                  │
│             │              │ large counters     │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Exact       │ numeric(p,   │ Money, quantities  │ 1999.99          │
│ decimal     │ s)           │ that must be exact │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Floating    │ double       │ Scientific values, │ 4.7              │
│ point       │ precision    │ ratings,           │                  │
│             │              │ coordinates; NOT   │                  │
│             │              │ money              │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Text        │ text         │ Almost all         │ 'Asha Rao'       │
│             │              │ strings: names,    │                  │
│             │              │ emails,            │                  │
│             │              │ descriptions       │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Text        │ varchar(n)   │ Strings with a     │ 'IN'             │
│             │              │ hard maximum       │                  │
│             │              │ length             │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Boolean     │ boolean      │ true / false flags │ true             │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Date and    │ timestamptz  │ Points in time:    │ '2026-11-28      │
│ time        │              │ created_at,        │ 09:30:00+00'     │
│             │              │ paid_at. Use this  │                  │
│             │              │ by default         │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Date        │ date         │ Calendar dates     │ '2026-12-31'     │
│             │              │ without time:      │                  │
│             │              │ birthday, due date │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Identifier  │ uuid         │ Public IDs, IDs    │ 'a0ee...a11'     │
│             │              │ generated in the   │                  │
│             │              │ app                │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Document    │ jsonb        │ Semi-structured    │ '{"theme":       │
│             │              │ data: settings,    │ "dark"}'         │
│             │              │ metadata, payloads │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Array       │ text[],      │ Small lists of     │ '{sql,postgres}' │
│             │ integer[]    │ simple values:     │                  │
│             │              │ tags               │                  │
├─────────────┼──────────────┼────────────────────┼──────────────────┤
│ Enum        │ CREATE TYPE  │ A fixed set of     │ 'shipped'        │
│             │ ... AS ENUM  │ states             │                  │
└─────────────┴──────────────┴────────────────────┴──────────────────┘
```

### JavaScript / MongoDB to PostgreSQL type mapping

```text
┌───────────────┬──────────────┬───────────────────┬─────────────────┐
│ JavaScript /  │ MongoDB BSON │ PostgreSQL        │ What the pg     │
│ TypeScript    │              │                   │ driver returns  │
│               │              │                   │ by default      │
╞═══════════════╪══════════════╪═══════════════════╪═════════════════╡
│ string        │ String       │ text              │ string          │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ number        │ Int32 /      │ integer / bigint  │ number / string │
│ (integer)     │ Int64        │                   │ (bigint)        │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ number        │ Decimal128   │ numeric(12,2)     │ string (to      │
│ (money)       │              │                   │ avoid precision │
│               │              │                   │ loss)           │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ number        │ Double       │ double precision  │ number          │
│ (float)       │              │                   │                 │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ boolean       │ Boolean      │ boolean           │ boolean         │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ Date          │ Date         │ timestamptz       │ Date            │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ string (id)   │ ObjectId     │ bigint identity   │ string          │
│               │              │ or uuid           │                 │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ object        │ Embedded     │ jsonb (or a       │ object (parsed) │
│               │ document     │ separate table)   │                 │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ array         │ Array        │ text[] / int[]    │ array           │
│               │              │ (or a child       │                 │
│               │              │ table)            │                 │
├───────────────┼──────────────┼───────────────────┼─────────────────┤
│ null          │ null         │ NULL              │ null            │
└───────────────┴──────────────┴───────────────────┴─────────────────┘
```

Note the **bigint and numeric returned as strings** rows: JavaScript numbers cannot safely hold
every 64-bit integer or exact decimal, so the `pg` driver returns them as strings by default.
Chapter 13 shows how to handle this.

### Seeing types in action

`::` is PostgreSQL's cast operator (convert a value to a type). `pg_typeof()` tells you a value's
type:

```sql
SELECT pg_typeof(1), pg_typeof(1.5), pg_typeof('a'::text), pg_typeof(now());
```

```text
 pg_typeof | pg_typeof | pg_typeof |        pg_typeof
-----------+-----------+-----------+--------------------------
 integer   | numeric   | text      | timestamp with time zone
(1 row)
```

`1.5` without a cast is `numeric` (exact), not floating point. `gen_random_uuid()` (built in since
PostgreSQL 13) creates a random UUID:

```sql
SELECT gen_random_uuid();
```

```text
           gen_random_uuid
--------------------------------------
 2fda3394-268b-4470-9c82-af400699baea
(1 row)
```

### Four type rules that prevent real bugs

1. **Money: `numeric`, never `real`/`double precision`.** Floats cannot represent 0.1 exactly;
   `numeric` can. (Or store integer cents in `bigint`.)
2. **Time: `timestamptz`, not `timestamp`.** `timestamptz` stores an absolute moment (internally
   UTC) and converts to the session time zone on display. Plain `timestamp` has no time zone and
   causes bugs when servers or users are in different zones.
3. **Strings: `text` is fine.** In PostgreSQL `text` and `varchar(n)` perform the same. Use
   `varchar(n)` or a `CHECK` only when a maximum length is a real business rule.
4. **Keys: `bigint` (or `uuid`), not `integer`.** Tables outgrow 2.1 billion IDs more often than
   people expect, and changing the type later is painful.

---

## 1.13 Identifiers, naming and case sensitivity

🟢 **Essential**

An **identifier** is the name of a database object: a table, column, schema, index and so on.

### PostgreSQL folds unquoted names to lowercase

```sql
CREATE TABLE Users (Id int);   -- actually creates table "users" with column "id"
SELECT * FROM USERS;           -- works: also folded to "users"
```

But **double-quoted** names keep their exact case, and must then always be quoted:

```sql
CREATE TABLE "Customers" ("firstName" text);
SELECT firstName FROM Customers;        -- ERROR: relation "customers" does not exist
SELECT "firstName" FROM "Customers";    -- works, but you must quote forever
```

```mermaid
flowchart LR
    A["You type: SELECT * FROM Users"] --> B{"Is the name<br/>in double quotes?"}
    B -- "No" --> C["Folded to lowercase:<br/>users"]
    B -- "Yes: &quot;Users&quot;" --> D["Kept exactly:<br/>Users"]
```

⚠️ **Common with ORMs:** Prisma, by default, creates tables and columns with the exact names from
your models, such as `"User"` and `"createdAt"`. Raw SQL against those tables then needs quotes
everywhere. Chapter 14 shows how to map models to `snake_case` names (`@@map`, `@map`).

### Naming conventions (recommended)

```text
┌─────────────┬───────────────────────────┬────────────────────────┐
│ Object      │ Convention                │ Example                │
╞═════════════╪═══════════════════════════╪════════════════════════╡
│ Tables      │ snake_case, plural        │ users, order_items     │
├─────────────┼───────────────────────────┼────────────────────────┤
│ Columns     │ snake_case                │ created_at, user_id    │
├─────────────┼───────────────────────────┼────────────────────────┤
│ Primary key │ id                        │ users.id               │
├─────────────┼───────────────────────────┼────────────────────────┤
│ Foreign key │ singular table name + _id │ orders.user_id         │
├─────────────┼───────────────────────────┼────────────────────────┤
│ Booleans    │ is_ / has_ prefix         │ is_active, has_shipped │
├─────────────┼───────────────────────────┼────────────────────────┤
│ Timestamps  │ _at suffix                │ created_at, deleted_at │
├─────────────┼───────────────────────────┼────────────────────────┤
│ Dates       │ _on or _date suffix       │ issued_on, birth_date  │
├─────────────┼───────────────────────────┼────────────────────────┤
│ Indexes     │ table_columns_idx         │ orders_user_id_idx     │
└─────────────┴───────────────────────────┴────────────────────────┘
```

- Avoid SQL **reserved words** as names (`user`, `order`, `group`, `table`). `user` is especially
  tricky: `SELECT * FROM user` does not fail, it returns the *current role name*. That is one
  reason tables are plural: `users`, `orders`, `groups`.
- Identifiers longer than **63 characters** are silently truncated.

### snake_case in the database, camelCase in TypeScript

PostgreSQL conventions use `snake_case`; JavaScript uses `camelCase`. Map between them at the
boundary (in your SQL with aliases like `created_at AS "createdAt"`, or with your ORM/query
builder), instead of quoting camelCase names inside the database.

---

## 1.14 Putting it together: your first real database

🟢 **Essential**

Run this complete script in psql. It creates a database, a schema, two related tables, inserts
data and runs a report. Every line is explained in the sections above.

```sql
-- 1. Create and connect to a database
CREATE DATABASE shop_dev;
\c shop_dev

-- 2. Main table in the default public schema
CREATE TABLE users (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL UNIQUE,
    full_name   text        NOT NULL,
    is_active   boolean     NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- 3. A second schema and a related table
CREATE SCHEMA billing;

CREATE TABLE billing.invoices (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint        NOT NULL REFERENCES public.users(id),
    amount      numeric(10,2) NOT NULL CHECK (amount >= 0),
    issued_on   date          NOT NULL DEFAULT current_date
);

-- 4. Data
INSERT INTO users (email, full_name) VALUES
    ('asha@example.com',  'Asha Rao'),
    ('ben@example.com',   'Ben Carter'),
    ('chen@example.com',  'Chen Li');

INSERT INTO users (email, full_name, is_active)
VALUES ('dina@example.com', 'Dina Shah', false);

INSERT INTO billing.invoices (user_id, amount) VALUES
    (1, 49.99),
    (1, 120.00),
    (2, 15.50);

-- 5. A report: how much has each user been billed?
SELECT u.full_name,
       count(i.id)                 AS invoice_count,
       coalesce(sum(i.amount), 0)  AS total_billed
FROM users u
LEFT JOIN billing.invoices i ON i.user_id = u.id
GROUP BY u.full_name
ORDER BY total_billed DESC;
```

Expected output of the report:

```text
 full_name  | invoice_count | total_billed
------------+---------------+--------------
 Asha Rao   |             2 |       169.99
 Ben Carter |             1 |        15.50
 Dina Shah  |             0 |            0
 Chen Li    |             0 |            0
(4 rows)
```

(Dina and Chen both have 0, so their relative order is not guaranteed. Add `, u.full_name` to the
`ORDER BY` to make it fully deterministic.)

What the report does, in plain English:

```text
┌──────────────────────────────────┬─────────────────────────────────┐
│ Clause                           │ Meaning                         │
╞══════════════════════════════════╪═════════════════════════════════╡
│ FROM users u                     │ Start from users; u is a short  │
│                                  │ alias                           │
├──────────────────────────────────┼─────────────────────────────────┤
│ LEFT JOIN billing.invoices i ON  │ Attach each user's invoices;    │
│ i.user_id = u.id                 │ keep users with no invoices     │
│                                  │ (LEFT)                          │
├──────────────────────────────────┼─────────────────────────────────┤
│ GROUP BY u.full_name             │ Collapse to one result row per  │
│                                  │ user                            │
├──────────────────────────────────┼─────────────────────────────────┤
│ count(i.id)                      │ Number of invoices in the group │
│                                  │ (0 when there are none)         │
├──────────────────────────────────┼─────────────────────────────────┤
│ coalesce(sum(i.amount), 0)       │ Sum of amounts; sum of nothing  │
│                                  │ is NULL, so coalesce turns it   │
│                                  │ into 0                          │
├──────────────────────────────────┼─────────────────────────────────┤
│ ORDER BY total_billed DESC       │ Highest billed first            │
└──────────────────────────────────┴─────────────────────────────────┘
```

You will learn each of these properly in chapters 2 and 6. The MongoDB equivalent would be an
aggregation pipeline with `$lookup`, `$unwind` (with `preserveNullAndEmptyArrays`), `$group` and
`$sort`.

Now try to break the relationship rules:

```sql
INSERT INTO billing.invoices (user_id, amount) VALUES (999, 10);
```

```text
ERROR:  insert or update on table "invoices" violates foreign key constraint "invoices_user_id_fkey"
DETAIL:  Key (user_id)=(999) is not present in table "users".
```

```sql
INSERT INTO billing.invoices (user_id, amount) VALUES (1, -5);
```

```text
ERROR:  new row for relation "invoices" violates check constraint "invoices_amount_check"
DETAIL:  Failing row contains (5, 1, -5.00, 2026-11-28).
```

Two lines of DDL (`REFERENCES` and `CHECK`) replaced validation code you would otherwise have to
write, test and remember in every code path that writes invoices.

### Peek at the server

```sql
SELECT pid, usename, application_name, state
FROM pg_stat_activity
WHERE datname = 'shop_dev';
```

```text
 pid | usename  | application_name | state
-----+----------+------------------+--------
  75 | postgres | psql             | active
(1 row)
```

Each row in `pg_stat_activity` is one backend **process** (section 1.5). When your Node.js app's
pool connects, its connections show up here too. This view is your first tool when debugging
"too many connections" or a stuck query.

```sql
SHOW max_connections;     -- 100 by default
SHOW shared_buffers;      -- 128MB by default
SELECT pg_size_pretty(pg_database_size('shop_dev'));   -- e.g. 7838 kB
```

---

## Common mistakes

```text
┌─────────────────────────┬───────────────────────┬──────────────────┐
│ Mistake                 │ Why it hurts          │ Do this instead  │
╞═════════════════════════╪═══════════════════════╪══════════════════╡
│ Using double quotes for │ Double quotes mean an │ Single quotes    │
│ strings: WHERE name =   │ identifier: column    │ for values:      │
│ "Asha"                  │ "Asha" does not exist │ 'Asha'           │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Forgetting the          │ psql waits silently   │ End statements   │
│ semicolon in psql       │ (prompt shows -#)     │ with ;           │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Relying on row order    │ Order changes         │ Always ORDER BY  │
│ without ORDER BY        │ unpredictably         │ when order       │
│                         │                       │ matters          │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Building the app on the │ One SQL-injection bug │ Create a         │
│ postgres superuser      │ = full server         │ dedicated app    │
│                         │ compromise            │ role (ch 15)     │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Using float types for   │ Rounding errors: 0.1  │ numeric(12,2) or │
│ money                   │ + 0.2 is not 0.3      │ integer cents    │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Using timestamp instead │ Time-zone bugs        │ timestamptz for  │
│ of timestamptz          │ between servers and   │ points in time   │
│                         │ users                 │                  │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ integer primary keys on │ Overflow at 2.1       │ bigint or uuid   │
│ growing tables          │ billion; painful      │                  │
│                         │ migration             │                  │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ CamelCase or quoted     │ Must quote forever;   │ snake_case,      │
│ identifiers             │ confusing errors      │ unquoted         │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Naming a table user or  │ Reserved words;       │ users, orders    │
│ order                   │ SELECT * FROM user    │                  │
│                         │ returns the role name │                  │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Opening a new           │ Slow (process fork)   │ Use a connection │
│ connection per HTTP     │ and exhausts          │ pool (ch 13)     │
│ request                 │ max_connections       │                  │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Assuming IDs are        │ Failed inserts and    │ Use count(*) to  │
│ consecutive             │ rollbacks leave gaps  │ count; IDs only  │
│                         │                       │ identify         │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Changing                │ Env vars only apply   │ Recreate the     │
│ POSTGRES_PASSWORD in    │ on an empty volume    │ volume, or ALTER │
│ docker-compose and      │                       │ ROLE ...         │
│ expecting it to apply   │                       │ PASSWORD         │
├─────────────────────────┼───────────────────────┼──────────────────┤
│ Keeping validation only │ Other code paths,     │ Put rules in     │
│ in app code             │ scripts and bugs      │ constraints too  │
│                         │ bypass it             │ (ch 05)          │
└─────────────────────────┴───────────────────────┴──────────────────┘
```

---

## Best practices

1. **Use Docker for local development** with the same major version as production.
2. **One database per environment**; schemas for grouping inside a database.
3. **Name things in `snake_case`, tables plural**, avoid reserved words and quoted identifiers.
4. **Default types:** `bigint` identity (or `uuid`) keys, `text`, `timestamptz`, `numeric` for money,
   `boolean NOT NULL DEFAULT ...` for flags.
5. **Make columns `NOT NULL` unless "unknown" is a real, meaningful state.**
6. **Let the database enforce rules** with `PRIMARY KEY`, `UNIQUE`, `NOT NULL`, `CHECK` and
   `REFERENCES`. Validate in the app for friendly messages, in the database for correctness.
7. **Use `RETURNING`** instead of a second query to get generated IDs and defaults.
8. **Keep the connection string in `DATABASE_URL`**, require SSL for remote databases, and never
   commit real credentials.
9. **Learn psql**; it is the tool you will have during an incident.
10. **Every structural change goes through a migration** (chapter 14), never by hand in production.

---

## Key takeaways

- PostgreSQL is a free, open-source, **relational** (object-relational) database server, and the
  default choice for most business applications.
- MongoDB stores self-contained **documents**; PostgreSQL stores **rows in tables** linked by
  **keys**, with each fact stored once and rules enforced by the database.
- **SQL is declarative**: you describe the result, the planner decides how to compute it.
- SQL has four families: **DDL** (structure), **DML** (data), **DCL** (permissions), **TCL**
  (transactions).
- PostgreSQL uses **one OS process per connection**, so connections are expensive: **always pool**.
- Changes are written to the **WAL** first; "COMMIT OK" means the data is durable.
- **MVCC** keeps old row versions so readers and writers do not block each other; **autovacuum**
  cleans up the leftovers.
- Hierarchy: **cluster → database → schema → table → row/column**. You can join across schemas but
  not across databases.
- `search_path` decides where unqualified table names are looked up; the default schema is `public`.
- Unquoted identifiers fold to **lowercase**; use `snake_case` and avoid quoting.
- Good defaults: `bigint` identity keys, `text`, `timestamptz`, `numeric` for money.
- Single quotes are **values**, double quotes are **names**.

---

## Practical exercise

**Scenario:** you are moving a small task-management app from MongoDB to PostgreSQL. In MongoDB,
a task document looks like this:

```js
{
  _id: ObjectId("..."),
  title: "Write PostgreSQL notes",
  done: false,
  priority: 2,               // 1 = high, 2 = medium, 3 = low
  dueDate: ISODate("2026-12-05"),
  owner: { name: "Asha Rao", email: "asha@example.com" },
  createdAt: ISODate("2026-11-28T09:00:00Z")
}
```

**Tasks:**

1. Create a database `tasks_dev` and connect to it.
2. Create a `users` table and a `tasks` table so that the owner's data is **not** duplicated in
   every task. Choose good types and constraints:
   - email is required and unique,
   - a task title is required and not empty,
   - `priority` must be 1, 2 or 3 and defaults to 2,
   - `done` defaults to false,
   - every task must belong to an existing user.
3. Insert 2 users and 5 tasks (at least one done, one overdue, one with no due date).
4. Use `RETURNING` to get the ID of one new task.
5. Write a query listing each user's name with their number of **unfinished** tasks.
6. Try three inserts that **should** fail (duplicate email, priority 5, unknown user) and read the
   error messages.
7. Use `\d tasks` and identify which indexes PostgreSQL created automatically.

<details>
<summary><strong>Show solution</strong></summary>

```sql
-- 1
CREATE DATABASE tasks_dev;
\c tasks_dev

-- 2
CREATE TABLE users (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL UNIQUE,
    full_name   text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tasks (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    owner_id    bigint      NOT NULL REFERENCES users(id),
    title       text        NOT NULL CHECK (length(trim(title)) > 0),
    done        boolean     NOT NULL DEFAULT false,
    priority    smallint    NOT NULL DEFAULT 2 CHECK (priority IN (1, 2, 3)),
    due_on      date,                                   -- NULL = no due date
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- 3
INSERT INTO users (email, full_name) VALUES
    ('asha@example.com', 'Asha Rao'),
    ('ben@example.com',  'Ben Carter');

INSERT INTO tasks (owner_id, title, done, priority, due_on) VALUES
    (1, 'Write PostgreSQL notes', false, 1, current_date + 7),
    (1, 'Install Docker',         true,  2, current_date - 3),
    (1, 'Renew passport',         false, 1, current_date - 1),   -- overdue
    (2, 'Plan sprint',            false, 2, NULL),               -- no due date
    (2, 'Review pull requests',   false, 3, current_date + 1);

-- 4
INSERT INTO tasks (owner_id, title) VALUES (2, 'Update README')
RETURNING id, priority, done;

-- 5
SELECT u.full_name, count(t.id) AS open_tasks
FROM users u
LEFT JOIN tasks t ON t.owner_id = u.id AND t.done = false
GROUP BY u.full_name
ORDER BY open_tasks DESC, u.full_name;

-- 6 (each one fails)
INSERT INTO users (email, full_name) VALUES ('asha@example.com', 'Duplicate');
INSERT INTO tasks (owner_id, title, priority) VALUES (1, 'Bad priority', 5);
INSERT INTO tasks (owner_id, title) VALUES (42, 'Unknown user');

-- 7
\d tasks
```

Expected output of step 5:

```text
 full_name  | open_tasks
------------+------------
 Ben Carter |          3
 Asha Rao   |          2
(2 rows)
```

Answers and notes:

- The owner's `name`/`email` moved to `users`; tasks keep only `owner_id`. Renaming a user now
  updates one row instead of every task.
- `due_on` is nullable on purpose: "no due date" is a real state, and `NULL` represents it.
- `smallint` with `CHECK (priority IN (1, 2, 3))` enforces the allowed values. (An enum type or
  a lookup table are alternatives, covered in chapters 3 and 5.)
- In step 5, `t.done = false` is in the `ON` clause, not in `WHERE`. If it were in `WHERE`, users
  with zero open tasks would disappear from the result. Chapter 6 explains why.
- Step 7: `\d tasks` lists only `tasks_pkey`. PostgreSQL does **not** automatically index foreign
  key columns such as `owner_id`. You will add that index yourself in chapter 8.

</details>

---

## Related files

- Previous: [00-README.md](00-README.md)
- Next: [02-SQL-Essentials.md](02-SQL-Essentials.md)
- Data types in depth: [03-Data-Types.md](03-Data-Types.md)
- Connection pooling and VACUUM: [12-Query-Optimization.md](12-Query-Optimization.md)

**Sources**

- PostgreSQL 17 documentation — <https://www.postgresql.org/docs/17/>
- Architectural fundamentals — <https://www.postgresql.org/docs/17/tutorial-arch.html>
- Database physical storage and WAL — <https://www.postgresql.org/docs/17/wal-intro.html>
- MVCC — <https://www.postgresql.org/docs/17/mvcc-intro.html>
- Schemas and search_path — <https://www.postgresql.org/docs/17/ddl-schemas.html>
- Identifiers and key words — <https://www.postgresql.org/docs/17/sql-syntax-lexical.html>
- Docker official image — <https://hub.docker.com/_/postgres>
