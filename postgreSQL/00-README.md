# PostgreSQL Handbook for Full Stack Engineers

> A permanent, beginner-to-production reference for **using, designing, optimizing and
> maintaining PostgreSQL** in real applications built with **React, TypeScript, Node.js and Express**.
>
> Written for an engineer with ~5 years of full stack experience whose main database so far has
> been **MongoDB**. Wherever it helps, a PostgreSQL idea is explained by comparing it with the
> MongoDB idea you already know.

---

## Table of contents

1. [What this handbook is (and is not)](#1-what-this-handbook-is-and-is-not)
2. [File status and description of every file](#2-file-status-and-description-of-every-file)
3. [Learning roadmap](#3-learning-roadmap)
4. [Dependencies between chapters](#4-dependencies-between-chapters)
5. [How each chapter is structured](#5-how-each-chapter-is-structured)
6. [Set up a practice environment (5 minutes)](#6-set-up-a-practice-environment-5-minutes)
7. [MongoDB to PostgreSQL vocabulary](#7-mongodb-to-postgresql-vocabulary)
8. [How to study and revise](#8-how-to-study-and-revise)
9. [Conventions and versions](#9-conventions-and-versions)

---

## 1. What this handbook is (and is not)

**It is** a guide for an *application engineer*: the person who designs the tables, writes the
queries, wires PostgreSQL into a Node.js API, and keeps it fast and safe in production.

**It is not** a database-internals course or a DBA certification guide. Internals (how pages are
stored on disk, how the planner estimates costs, how WAL works) appear only where they explain a
decision you will make as an application developer, for example "why is my query slow" or "why
does my table keep growing".

```mermaid
flowchart LR
    A["Fundamentals<br/>Ch 01-03"] --> B["Design<br/>Ch 04-05"]
    B --> C["Querying<br/>Ch 06-07"]
    C --> D["Advanced features<br/>Ch 08-11"]
    D --> E["Performance<br/>Ch 12"]
    E --> F["Node.js integration<br/>Ch 13-14"]
    F --> G["Production<br/>Ch 15-16"]
    G --> H["Real project<br/>Ch 17"]
    style H fill:#d4f4dd,stroke:#2b8a3e
```

---

## 2. File status and description of every file

| # | File | What you learn | Status |
|---|------|----------------|--------|
| 00 | [00-README.md](00-README.md) | This index, roadmap, setup | Written |
| 01 | [01-PostgreSQL-Fundamentals.md](01-PostgreSQL-Fundamentals.md) | What PostgreSQL is, relational model, architecture, install, database/schema/table/row/column, first queries | Written |
| 02 | [02-SQL-Essentials.md](02-SQL-Essentials.md) | SELECT/INSERT/UPDATE/DELETE, WHERE, ORDER BY, LIMIT/OFFSET, DISTINCT, aliases, operators, NULL, aggregates, GROUP BY/HAVING, CASE | Written |
| 03 | [03-Data-Types.md](03-Data-Types.md) | Numeric, text, boolean, date/time, UUID, enum, arrays, JSON overview, choosing the right type | Written |
| 04 | [04-Database-Design.md](04-Database-Design.md) | Modelling, normalization, denormalization, ER diagrams, designing schemas for real apps | Written |
| 05 | [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md) | Primary/foreign keys, all constraints, 1:1, 1:N, N:M, ON DELETE rules | Written |
| 06 | [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md) | INNER/LEFT/RIGHT/FULL/CROSS/SELF joins, subqueries, EXISTS, LATERAL, UNION/INTERSECT/EXCEPT | Written |
| 07 | [07-CTEs-and-Window-Functions.md](07-CTEs-and-Window-Functions.md) | CTEs, recursive CTEs, window functions, ranking, running totals | Written |
| 08 | [08-Indexes.md](08-Indexes.md) | B-tree, hash, GIN, GiST, BRIN, composite, partial, expression, covering indexes | Written |
| 09 | [09-Transactions.md](09-Transactions.md) | ACID, isolation levels, MVCC, locks, deadlocks, sequences and identity columns | Written |
| 10 | [10-JSON-and-JSONB.md](10-JSON-and-JSONB.md) | JSONB operators, indexing JSONB, arrays, custom types, when to use JSONB vs columns | Written |
| 11 | [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md) | Views, materialized views, functions, procedures, triggers | Written |
| 12 | [12-Query-Optimization.md](12-Query-Optimization.md) | Query execution, EXPLAIN ANALYZE, slow queries, N+1, connection pooling, VACUUM/ANALYZE | Written |
| 13 | [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md) | `pg` library, pools, CRUD, parameterized queries, transactions, Express integration ([example API](examples/13-express-pg/)) | Written |
| 14 | [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md) | Prisma, Drizzle, migrations, seed data ([Prisma](examples/14-prisma/) and [Drizzle](examples/14-drizzle/) examples) | Written |
| 15 | [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md) | Roles, permissions, concurrency, replication, high availability, scaling ([lab](examples/15-production/)) | Written |
| 16 | [16-Backup-Security-and-Monitoring.md](16-Backup-Security-and-Monitoring.md) | Backup/restore, security hardening, logging, monitoring | Written |
| 17 | [17-Real-World-Database-Project.md](17-Real-World-Database-Project.md) | Full e-commerce database: ER diagram, schema, queries, indexes, transactions, Node.js API ([project](examples/17-ecommerce/)) | Written |
| 18 | [18-PostgreSQL-Cheat-Sheet.md](18-PostgreSQL-Cheat-Sheet.md) | Quick reference: syntax, safe patterns, emergency queries, error codes | Written |

> The original request that defines the scope of these notes is saved in
> [master-prompt.md](master-prompt.md).

---

## 3. Learning roadmap

Read the chapters **in order** the first time. Each chapter assumes the ones before it.

```text
┌───────────────┬────────────┬──────────────┬────────────────────────┐
│ Stage         │ Chapters   │ Goal         │ You can now...         │
╞═══════════════╪════════════╪══════════════╪════════════════════════╡
│ 1.            │ 01, 02, 03 │ Speak SQL    │ Create tables, insert  │
│ Foundations   │            │              │ data, query and        │
│               │            │              │ summarize it           │
├───────────────┼────────────┼──────────────┼────────────────────────┤
│ 2. Design     │ 04, 05     │ Model data   │ Turn app requirements  │
│               │            │ well         │ into a correct,        │
│               │            │              │ normalized schema      │
├───────────────┼────────────┼──────────────┼────────────────────────┤
│ 3. Querying   │ 06, 07     │ Ask hard     │ Combine tables, write  │
│               │            │ questions    │ reports, rank and      │
│               │            │              │ paginate               │
├───────────────┼────────────┼──────────────┼────────────────────────┤
│ 4. Power      │ 08, 09,    │ Use          │ Make queries fast,     │
│ features      │ 10, 11     │ PostgreSQL   │ keep data consistent,  │
│               │            │ fully        │ store JSON             │
├───────────────┼────────────┼──────────────┼────────────────────────┤
│ 5.            │ 12         │ Diagnose     │ Read EXPLAIN output    │
│ Performance   │            │ slowness     │ and fix slow queries   │
├───────────────┼────────────┼──────────────┼────────────────────────┤
│ 6.            │ 13, 14     │ Ship         │ Use PostgreSQL safely  │
│ Application   │            │ features     │ from Node.js, Prisma   │
│               │            │              │ or Drizzle             │
├───────────────┼────────────┼──────────────┼────────────────────────┤
│ 7. Production │ 15, 16,    │ Run it for   │ Secure, back up,       │
│               │ 17, 18     │ real         │ monitor and scale a    │
│               │            │              │ real database          │
└───────────────┴────────────┴──────────────┴────────────────────────┘
```

**Suggested pace (1 to 1.5 hours a day):**

```text
┌──────┬──────────┬──────────────────────────────────────────────────┐
│ Week │ Chapters │ Practice                                         │
╞══════╪══════════╪══════════════════════════════════════════════════╡
│ 1    │ 01-03    │ Install PostgreSQL, do every example in psql     │
├──────┼──────────┼──────────────────────────────────────────────────┤
│ 2    │ 04-05    │ Design the schema of an app you have already     │
│      │          │ built with MongoDB                               │
├──────┼──────────┼──────────────────────────────────────────────────┤
│ 3    │ 06-07    │ Write 20 report queries against that schema      │
├──────┼──────────┼──────────────────────────────────────────────────┤
│ 4    │ 08-11    │ Add indexes, transactions and a JSONB column to  │
│      │          │ it                                               │
├──────┼──────────┼──────────────────────────────────────────────────┤
│ 5    │ 12-14    │ Build an Express API on it with pg, then with    │
│      │          │ Prisma or Drizzle                                │
├──────┼──────────┼──────────────────────────────────────────────────┤
│ 6    │ 15-18    │ Backups, roles, monitoring; build the chapter 17 │
│      │          │ project                                          │
└──────┴──────────┴──────────────────────────────────────────────────┘
```

---

## 4. Dependencies between chapters

```mermaid
flowchart TD
    C01[01 Fundamentals] --> C02[02 SQL Essentials]
    C02 --> C03[03 Data Types]
    C03 --> C04[04 Database Design]
    C04 --> C05[05 Constraints and Relationships]
    C05 --> C06[06 Joins and Subqueries]
    C06 --> C07[07 CTEs and Window Functions]
    C05 --> C08[08 Indexes]
    C06 --> C08
    C02 --> C09[09 Transactions]
    C03 --> C10[10 JSON and JSONB]
    C08 --> C10
    C07 --> C11[11 Functions and Triggers]
    C08 --> C12[12 Query Optimization]
    C09 --> C12
    C09 --> C13[13 PostgreSQL with Node.js]
    C13 --> C14[14 ORM and Migrations]
    C12 --> C15[15 Production Engineering]
    C14 --> C15
    C15 --> C16[16 Backup Security Monitoring]
    C16 --> C17[17 Real-World Project]
    C17 --> C18[18 Cheat Sheet]
```

**Shortcut for an urgent work task:** if you need to connect an existing Express app to PostgreSQL
this week, read 01 → 02 → 05 → 09 → 13, then come back for the rest.

---

## 5. How each chapter is structured

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Part of a chapter        │ What it gives you                       │
╞══════════════════════════╪═════════════════════════════════════════╡
│ Table of contents        │ Jump straight to the section you need   │
├──────────────────────────┼─────────────────────────────────────────┤
│ What / Why / When        │ The plain-English idea and the problem  │
│                          │ it solves                               │
├──────────────────────────┼─────────────────────────────────────────┤
│ Syntax                   │ The exact SQL grammar, with optional    │
│                          │ parts explained                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Example + expected       │ Runnable SQL and what psql prints back  │
│ output                   │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ MongoDB comparison       │ The closest MongoDB idea, and where the │
│                          │ analogy breaks                          │
├──────────────────────────┼─────────────────────────────────────────┤
│ Diagrams and tables      │ Mermaid diagrams and comparison tables  │
├──────────────────────────┼─────────────────────────────────────────┤
│ Common mistakes          │ Errors real teams make, and how to      │
│                          │ avoid them                              │
├──────────────────────────┼─────────────────────────────────────────┤
│ Best practices / In      │ What changes when real users and real   │
│ production               │ data arrive                             │
├──────────────────────────┼─────────────────────────────────────────┤
│ Key takeaways            │ The 8-12 facts to remember              │
├──────────────────────────┼─────────────────────────────────────────┤
│ Practical exercise       │ A task to do yourself, with a hidden    │
│                          │ solution                                │
└──────────────────────────┴─────────────────────────────────────────┘
```

**Markers used in the text:**

| Marker | Meaning |
|--------|---------|
| 🟢 **Essential** | Every full stack engineer using PostgreSQL needs this |
| 🟡 **Important** | Needed once your app has real traffic or real data |
| 🔵 **Optional** | Useful background; skip on first read |
| 🍃 **MongoDB comparison** | How this maps to what you already know |
| ⚠️ **Common mistake** | A trap to avoid |
| 🏭 **In production** | What matters when the app is live |

---

## 6. Set up a practice environment (5 minutes)

The fastest, cleanest way is Docker. Nothing gets installed on your machine, and you can delete
everything with one command.

```bash
# 1. Start PostgreSQL 17 in a container, with a persistent volume
docker run -d \
  --name pg-learn \
  -e POSTGRES_USER=dev \
  -e POSTGRES_PASSWORD=devpassword \
  -e POSTGRES_DB=learn \
  -p 5432:5432 \
  -v pg-learn-data:/var/lib/postgresql/data \
  postgres:17

# 2. Open the psql shell inside the container
docker exec -it pg-learn psql -U dev -d learn
```

You should see:

```text
psql (17.x (Debian 17.x-1.pgdg120+1))
Type "help" for help.

learn=#
```

`learn=#` is the prompt: `learn` is the database you are connected to, and `#` means you are a
superuser (a normal user sees `=>`).

```bash
# Stop / start later (data is kept in the pg-learn-data volume)
docker stop pg-learn
docker start pg-learn

# Delete everything, including data
docker rm -f pg-learn && docker volume rm pg-learn-data
```

Native installation (apt, Homebrew, Windows installer) and GUI tools are covered in
[01-PostgreSQL-Fundamentals.md § 1.6](01-PostgreSQL-Fundamentals.md#16-installation-and-setup).

---

## 7. MongoDB to PostgreSQL vocabulary

Keep this table open while reading the first few chapters.

```text
┌───────────────────┬──────────────────────┬─────────────────────────┐
│ MongoDB           │ PostgreSQL           │ Note                    │
╞═══════════════════╪══════════════════════╪═════════════════════════╡
│ Cluster / mongod  │ Cluster / postgres   │ One running server      │
│ server            │ server               │ process managing many   │
│                   │                      │ databases               │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Database          │ Database             │ Same idea; you connect  │
│                   │                      │ to one database at a    │
│                   │                      │ time                    │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ (no equivalent)   │ Schema               │ A namespace (folder)    │
│                   │                      │ inside a database;      │
│                   │                      │ default is public       │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Collection        │ Table                │ A table has a fixed,    │
│                   │                      │ enforced set of columns │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Document          │ Row                  │ A row has exactly the   │
│                   │                      │ table's columns, no     │
│                   │                      │ more                    │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Field             │ Column               │ Every column has one    │
│                   │                      │ declared data type      │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ _id (ObjectId)    │ Primary key (often   │ You choose the type; it │
│                   │ bigint identity or   │ is not automatic        │
│                   │ uuid)                │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Embedded document │ Separate table +     │ Relations are           │
│ / array           │ foreign key (or      │ first-class in          │
│                   │ JSONB)               │ PostgreSQL              │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ $lookup           │ JOIN                 │ Joins are cheap, normal │
│                   │                      │ and optimized           │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Aggregation       │ SELECT with GROUP    │ SQL is declarative: say │
│ pipeline          │ BY, window           │ what, not how           │
│                   │ functions, CTEs      │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Mongoose schema   │ CREATE TABLE +       │ Validation lives in the │
│                   │ constraints          │ database itself         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ createIndex()     │ CREATE INDEX         │ More index types        │
│                   │                      │ (B-tree, GIN, GiST,     │
│                   │                      │ BRIN...)                │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Multi-document    │ Transaction (BEGIN   │ Every statement is      │
│ transaction       │ ... COMMIT)          │ transactional by        │
│                   │                      │ default                 │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ mongosh           │ psql                 │ The command-line shell  │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ MongoDB Compass   │ pgAdmin, DBeaver,    │ GUI clients             │
│                   │ TablePlus            │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ mongoose          │ pg, Prisma, Drizzle, │ Node.js libraries       │
│                   │ Knex                 │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ mongodump /       │ pg_dump / pg_restore │ Logical backups         │
│ mongorestore      │                      │                         │
├───────────────────┼──────────────────────┼─────────────────────────┤
│ Replica set       │ Primary + streaming  │ Covered in chapter 15   │
│                   │ replicas             │                         │
└───────────────────┴──────────────────────┴─────────────────────────┘
```

---

## 8. How to study and revise

1. **Type every example yourself** in psql. Do not copy and paste on the first pass; typing SQL
   is how the syntax becomes automatic.
2. **Break things on purpose.** Insert a duplicate email, delete a referenced row, insert text into
   an integer column. Reading the error messages is half of learning PostgreSQL.
3. **Do the exercise** at the end of every chapter before opening the solution.
4. **Translate one of your MongoDB projects.** Re-modelling data you already understand is the
   fastest way to think relationally.
5. **Revise** with the Key takeaways sections and, later, the cheat sheet (chapter 18).

---

## 9. Conventions and versions

- **PostgreSQL version:** examples target **PostgreSQL 17** and work on **14+** unless marked.
  Features newer than 14 are labelled with the version that introduced them.
- **SQL style:** keywords in `UPPERCASE`, identifiers in `snake_case`, one clause per line for
  anything longer than one line. Table names are **plural** (`users`, `orders`).
- **Every SQL example is executable** in PostgreSQL. Output blocks show what psql prints.
- **psql meta-commands** start with a backslash (`\dt`, `\d users`). They are psql features, not
  SQL, and will not work from Node.js.
- **Node.js examples** use TypeScript, Node 20+, and the `pg` library unless stated otherwise.
- **Official documentation:** <https://www.postgresql.org/docs/current/>
