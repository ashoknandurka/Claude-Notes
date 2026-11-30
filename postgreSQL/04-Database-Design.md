# Chapter 4 — Database Design

> **Goal of this chapter:** learn to turn application requirements into a correct, maintainable
> relational schema. You will learn a repeatable design process, how to find entities,
> attributes and relationships, how to draw and read ER diagrams, why normalization exists (by
> watching a badly designed table break), when to denormalize on purpose, the modelling patterns
> every real app needs, how to translate MongoDB documents into tables, and you will build a
> complete multi-tenant task-management schema.
>
> **Prerequisites:** [01](01-PostgreSQL-Fundamentals.md), [02](02-SQL-Essentials.md),
> [03](03-Data-Types.md).
> **Next:** [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md)

---

## Table of contents

- [4.1 What database design is, and why it matters more than in MongoDB](#41-what-database-design-is-and-why-it-matters-more-than-in-mongodb)
- [4.2 The design process, step by step](#42-the-design-process-step-by-step)
- [4.3 Finding entities and attributes](#43-finding-entities-and-attributes)
- [4.4 Choosing keys: natural vs surrogate](#44-choosing-keys-natural-vs-surrogate)
- [4.5 Relationships: cardinality and optionality](#45-relationships-cardinality-and-optionality)
- [4.6 ER diagrams](#46-er-diagrams)
- [4.7 Normalization: watching a bad design break](#47-normalization-watching-a-bad-design-break)
- [4.8 The normal forms: 1NF, 2NF, 3NF, BCNF](#48-the-normal-forms-1nf-2nf-3nf-bcnf)
- [4.9 Denormalization: breaking the rules on purpose](#49-denormalization-breaking-the-rules-on-purpose)
- [4.10 Modelling patterns for real applications](#410-modelling-patterns-for-real-applications)
- [4.11 From MongoDB documents to tables](#411-from-mongodb-documents-to-tables)
- [4.12 Worked example: a multi-tenant task manager](#412-worked-example-a-multi-tenant-task-manager)
- [4.13 Schema review checklist](#413-schema-review-checklist)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

> **About joins in this chapter:** some examples use `JOIN` to combine tables. Read
> `JOIN customers c ON c.id = o.customer_id` as "attach the customer whose id matches this
> order's customer_id". Chapter 6 explains joins fully. Constraints (`REFERENCES`, `ON DELETE`,
> composite keys) are introduced here as design tools and explained in depth in chapter 5.

---

## 4.1 What database design is, and why it matters more than in MongoDB

🟢 **Essential**

**Database design** (or **data modelling**) is deciding which tables exist, which columns each
has, how tables relate, and which rules the database enforces.

### The mindset shift

🍃 In MongoDB the usual advice is **"design for your queries"**: look at the screens of your app,
and shape each document so that one screen needs one read. Data is often duplicated across
documents to make that possible.

PostgreSQL design starts from a different question: **"what are the facts, and how do they
relate?"** You store each fact **once**, in the table it belongs to, and let `JOIN` assemble
whatever shape each screen needs at query time.

```text
┌─────────────────┬──────────────────────┬───────────────────────────┐
│                 │ MongoDB-style design │ Relational design         │
╞═════════════════╪══════════════════════╪═══════════════════════════╡
│ Starting point  │ The screens / access │ The real-world things and │
│                 │ patterns             │ their relationships       │
├─────────────────┼──────────────────────┼───────────────────────────┤
│ Shape of stored │ Matches one query's  │ Neutral: serves many      │
│ data            │ output               │ queries                   │
├─────────────────┼──────────────────────┼───────────────────────────┤
│ Duplication     │ Common and           │ Avoided by default        │
│                 │ intentional          │ (normalization)           │
├─────────────────┼──────────────────────┼───────────────────────────┤
│ New screen /    │ May need a new       │ Usually just a new query  │
│ new report      │ document shape or a  │                           │
│                 │ data migration       │                           │
├─────────────────┼──────────────────────┼───────────────────────────┤
│ Integrity       │ Application code     │ The database enforces     │
│                 │ keeps copies in sync │ relationships and rules   │
├─────────────────┼──────────────────────┼───────────────────────────┤
│ Cost of a wrong │ Painful migration of │ Painful migration of      │
│ early decision  │ documents            │ tables, but rarer,        │
│                 │                      │ because the model mirrors │
│                 │                      │ reality                   │
└─────────────────┴──────────────────────┴───────────────────────────┘
```

The payoff: when product asks for a new feature ("show each customer's orders by category for the
last 90 days"), a well-normalized schema can usually answer it with a **new query**, without
changing any data.

### Why design deserves real time

A schema outlives the code that uses it. Front-end frameworks change, the API gets rewritten, but
the tables (and the data in them) remain. A bad schema causes:

- **Inconsistent data** (the same customer with two different addresses).
- **Complex, slow queries** that fight the structure.
- **Expensive migrations** later, on large tables, under live traffic.

An hour spent on a diagram before writing `CREATE TABLE` routinely saves weeks later.

---

## 4.2 The design process, step by step

🟢 **Essential**

```mermaid
flowchart TD
    A["1. Gather requirements<br/>user stories, screens, reports, rules"] --> B["2. Identify entities<br/>the nouns: user, project, task"]
    B --> C["3. List attributes<br/>the facts about each entity"]
    C --> D["4. Define relationships<br/>1:1, 1:N, N:M, with optionality"]
    D --> E["5. Choose keys<br/>primary and foreign keys"]
    E --> F["6. Normalize<br/>remove duplicated facts (to 3NF)"]
    F --> G["7. Add constraints<br/>NOT NULL, UNIQUE, CHECK, FK actions"]
    G --> H["8. Check against queries<br/>can every screen and report be answered?"]
    H --> I["9. Add indexes<br/>for the important queries"]
    I --> J["10. Review, then write migrations"]
    H -- "missing data or awkward query" --> B
```

```text
┌────────────────┬──────────────────────────┬────────────────────────┐
│ Step           │ Output                   │ Tip                    │
╞════════════════╪══════════════════════════╪════════════════════════╡
│ 1.             │ A list of user stories,  │ Ask "what can never    │
│ Requirements   │ screens, reports and     │ happen?": those become │
│                │ business rules           │ constraints            │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 2. Entities    │ A list of nouns that the │ If you would give it   │
│                │ business tracks          │ an ID and a page, it   │
│                │ individually             │ is an entity           │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 3. Attributes  │ Columns with types       │ Every attribute must   │
│                │                          │ describe its entity    │
│                │                          │ directly               │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 4.             │ Lines on the diagram,    │ Read each relationship │
│ Relationships  │ with cardinality         │ aloud in both          │
│                │                          │ directions             │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 5. Keys        │ id columns and foreign   │ Surrogate bigint keys  │
│                │ key columns              │ by default (4.4)       │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 6. Normalize   │ Facts stored once        │ 3NF is the target for  │
│                │                          │ most tables            │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 7. Constraints │ DDL with rules           │ Every rule the         │
│                │                          │ database can enforce,  │
│                │                          │ it should              │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 8. Validate    │ Sample queries for the   │ Write the SQL now, not │
│                │ main screens             │ after the migration    │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 9. Indexes     │ CREATE INDEX statements  │ Foreign keys and       │
│                │                          │ frequent filters first │
│                │                          │ (ch 08)                │
├────────────────┼──────────────────────────┼────────────────────────┤
│ 10. Review     │ A schema a teammate can  │ Names should explain   │
│                │ understand               │ themselves             │
└────────────────┴──────────────────────────┴────────────────────────┘
```

Design is **iterative**: writing the queries in step 8 almost always reveals a missing attribute
or relationship.

---

## 4.3 Finding entities and attributes

🟢 **Essential**

### From user stories to entities

Take these requirements for a task-management SaaS app:

> - Companies sign up as **organizations**. **Users** can belong to several organizations, with a
>   **role** in each (owner, admin, member).
> - An organization has **projects**. A project has **tasks**.
> - A task can be **assigned** to one user, has a status, priority and due date, and can have
>   **subtasks**.
> - Tasks can be tagged with **labels**, which are defined per organization.
> - Users write **comments** on tasks.
> - Every change to a task is recorded in an **activity history**.
> - Each user has personal **settings** (time zone, theme).

**Nouns** are candidate entities: organization, user, role, project, task, subtask, label,
comment, activity, settings.

Then refine each candidate:

```text
┌─────────────────────┬─────────────────────┬────────────────────────┐
│ Candidate           │ Decision            │ Reason                 │
╞═════════════════════╪═════════════════════╪════════════════════════╡
│ organization, user, │ Entity (table)      │ Tracked individually,  │
│ project, task,      │                     │ has its own attributes │
│ label, comment      │                     │ and identity           │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ role                │ Attribute of the    │ A role describes "user │
│                     │ membership          │ X in organization Y",  │
│                     │                     │ not the user alone     │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ membership          │ Entity (join table) │ Hidden in "users       │
│                     │                     │ belong to              │
│                     │                     │ organizations with a   │
│                     │                     │ role"                  │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ subtask             │ Not a new table: a  │ It has exactly the     │
│                     │ task with a         │ same attributes as a   │
│                     │ parent_task_id      │ task                   │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ activity history    │ Entity              │ Many events per task,  │
│                     │ (task_events)       │ each with its own time │
│                     │                     │ and actor              │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ settings            │ Separate 1:1 table  │ Optional, changes      │
│                     │ (or columns on      │ independently; see 4.5 │
│                     │ users)              │                        │
├─────────────────────┼─────────────────────┼────────────────────────┤
│ status, priority    │ Attributes of task  │ Single values from a   │
│                     │                     │ small fixed set        │
└─────────────────────┴─────────────────────┴────────────────────────┘
```

### Rules of thumb for attributes

- An attribute describes **its own entity, directly**. `tasks.assignee_name` does not describe the
  task; it describes a user. Store `assignee_id` instead.
- **Atomic values**: one fact per column. Not `"Asha Rao, Ben Carter"` in a `members` column.
- **Derived values are usually computed, not stored** (age from birth date, order total from line
  items), unless you have a measured reason (4.9).
- Each attribute gets the **right type** and a decision about **NULL** (chapter 3).

---

## 4.4 Choosing keys: natural vs surrogate

🟢 **Essential**

Every table needs a **primary key**: a column (or set of columns) whose value uniquely identifies
each row and never changes.

```text
┌─────────────┬──────────────────────────┬───────────────────────────┐
│ Kind        │ What it is               │ Examples                  │
╞═════════════╪══════════════════════════╪═══════════════════════════╡
│ Natural key │ A real-world attribute   │ email, ISBN, country code │
│             │ that is already unique   │ 'IN', SKU                 │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Surrogate   │ A meaningless value      │ bigint identity 10452,    │
│ key         │ generated only to        │ uuid                      │
│             │ identify the row         │                           │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Composite   │ Several columns that are │ (organization_id,         │
│ key         │ unique together          │ user_id) in memberships   │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Candidate   │ Any column set that      │ users.id and users.email  │
│ key         │ could be the primary key │ are both candidates       │
└─────────────┴──────────────────────────┴───────────────────────────┘
```

### Why surrogate keys are the default

Natural keys look attractive, but real-world "unique, never changing" values change:

- People **change email addresses**. If `email` were the primary key, every foreign key in
  `orders`, `comments` and `sessions` would have to change too.
- SKUs get **renamed** when product lines are reorganized.
- "Unique" identifiers like phone numbers or national ID numbers get **reassigned**, have
  **typos**, or have **privacy** rules that forbid storing them in many tables.

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Use a surrogate key       │ A natural or composite key is fine     │
│ (bigint / uuid)           │                                        │
╞═══════════════════════════╪════════════════════════════════════════╡
│ Almost every entity       │ Pure join tables: memberships          │
│ table: users, orders,     │ (organization_id, user_id)             │
│ products, tasks           │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ When the natural value    │ Stable international codes used as     │
│ could ever change         │ lookup keys: currencies ('USD'),       │
│                           │ countries ('IN')                       │
├───────────────────────────┼────────────────────────────────────────┤
│ When the natural value is │ Child rows identified within a parent: │
│ sensitive (email, phone)  │ (order_id, line_no)                    │
└───────────────────────────┴────────────────────────────────────────┘
```

**Rule:** use a surrogate `id` as the primary key, and **also** declare the natural key as `UNIQUE`
(`email text NOT NULL UNIQUE`). You get stable references *and* the business rule.

---

## 4.5 Relationships: cardinality and optionality

🟢 **Essential**

A **relationship** says how rows in one table relate to rows in another. Describe each one with
two properties:

- **Cardinality**: how many? (one or many)
- **Optionality**: must there be at least one? (zero allowed or not)

Always read a relationship **in both directions**:

> "An organization has **zero or more** projects. A project belongs to **exactly one**
> organization."

### The three relationship types

```text
┌───────────────┬────────────┬────────────────────────┬──────────────┐
│ Type          │ Example    │ How it is stored       │ Chapter 5    │
│               │            │                        │ detail       │
╞═══════════════╪════════════╪════════════════════════╪══════════════╡
│ One-to-many   │ One        │ Foreign key on the     │ The most     │
│ (1:N)         │ project    │ "many" side:           │ common       │
│               │ has many   │ tasks.project_id       │ relationship │
│               │ tasks      │                        │              │
├───────────────┼────────────┼────────────────────────┼──────────────┤
│ Many-to-many  │ Tasks have │ A join table:          │ Join tables  │
│ (N:M)         │ many       │ task_labels (task_id,  │ can carry    │
│               │ labels; a  │ label_id)              │ extra        │
│               │ label is   │                        │ columns      │
│               │ on many    │                        │ (role)       │
│               │ tasks      │                        │              │
├───────────────┼────────────┼────────────────────────┼──────────────┤
│ One-to-one    │ A user has │ Foreign key that is    │ Used to      │
│ (1:1)         │ at most    │ also unique (often the │ split        │
│               │ one        │ PK):                   │ optional or  │
│               │ settings   │ user_settings.user_id  │ rarely-read  │
│               │ row        │                        │ data         │
└───────────────┴────────────┴────────────────────────┴──────────────┘
```

```mermaid
flowchart LR
    subgraph OneToMany["1:N  foreign key on the many side"]
        P["projects<br/>id"] --- T["tasks<br/>project_id"]
    end
    subgraph ManyToMany["N:M  join table"]
        T2["tasks<br/>id"] --- TL["task_labels<br/>task_id, label_id"] --- L["labels<br/>id"]
    end
    subgraph OneToOne["1:1  unique foreign key"]
        U["users<br/>id"] --- S["user_settings<br/>user_id (PK)"]
    end
```

### Optionality decides NULL and NOT NULL

```text
┌─────────────────────┬──────────────────────────────────────────────┐
│ Statement           │ Column definition                            │
╞═════════════════════╪══════════════════════════════════════════════╡
│ A task must belong  │ tasks.project_id bigint NOT NULL REFERENCES  │
│ to a project        │ projects                                     │
├─────────────────────┼──────────────────────────────────────────────┤
│ A task may have an  │ tasks.assignee_id bigint REFERENCES users    │
│ assignee            │ (nullable)                                   │
├─────────────────────┼──────────────────────────────────────────────┤
│ A task may have a   │ tasks.parent_task_id bigint REFERENCES tasks │
│ parent task         │ (nullable, self-reference)                   │
├─────────────────────┼──────────────────────────────────────────────┤
│ A project must have │ Not expressible with a foreign key; enforce  │
│ at least one task   │ in the app or with a trigger, or reconsider  │
│                     │ the rule                                     │
└─────────────────────┴──────────────────────────────────────────────┘
```

"At least one child" rules are rare and awkward in any database; usually the right answer is to
relax the rule (an empty project is fine).

### When is one-to-one worth a separate table?

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Keep the columns in the  │ Split into a 1:1 table when             │
│ main table when          │                                         │
╞══════════════════════════╪═════════════════════════════════════════╡
│ The data is always       │ The data is optional (most users have   │
│ present and always read  │ none)                                   │
├──────────────────────────┼─────────────────────────────────────────┤
│ It is small              │ It is large (a long bio, a big JSON     │
│                          │ blob) and rarely read                   │
├──────────────────────────┼─────────────────────────────────────────┤
│ It has the same access   │ It is sensitive (password hashes, tax   │
│ rules                    │ IDs) and needs separate permissions     │
├──────────────────────────┼─────────────────────────────────────────┤
│                          │ It belongs to a different module or     │
│                          │ service (billing details)               │
└──────────────────────────┴─────────────────────────────────────────┘
```

---

## 4.6 ER diagrams

🟢 **Essential**

An **entity-relationship (ER) diagram** is a picture of your schema: boxes for tables, lines for
relationships. It is the single most useful artefact in design reviews.

### Crow's foot notation

The symbols at the end of each line show cardinality and optionality:

```text
  Symbol (at the end of a line)    Meaning
  ─────────────────────────────    ────────────────────────────
  ──||                             exactly one
  ──o|                             zero or one
  ──|{                             one or more
  ──o{                             zero or more ("crow's foot")
```

Read `organizations ||--o{ projects` as: "one organization has zero or more projects; each project
has exactly one organization".

### Mermaid ER diagrams

Mermaid (rendered by GitHub, GitLab, VS Code and these notes) uses exactly this notation:

```text
erDiagram
    organizations ||--o{ projects : "has"
    projects      ||--o{ tasks    : "contains"
    users         |o--o{ tasks    : "is assigned"

    projects {
        bigint id PK
        bigint organization_id FK
        text   name
    }
```

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Mermaid syntax   │ Meaning                                         │
╞══════════════════╪═════════════════════════════════════════════════╡
│ A ||--o{ B :     │ One A has zero or more B (the common 1:N)       │
│ "label"          │                                                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ A ||--|{ B       │ One A has one or more B                         │
├──────────────────┼─────────────────────────────────────────────────┤
│ A ||--o| B       │ One A has zero or one B (optional 1:1)          │
├──────────────────┼─────────────────────────────────────────────────┤
│ A |o--o{ B       │ Zero or one A per B: B's foreign key is         │
│                  │ nullable                                        │
├──────────────────┼─────────────────────────────────────────────────┤
│ -- vs ..         │ Solid line: identifying (child key includes     │
│                  │ parent key); dotted: non-identifying            │
├──────────────────┼─────────────────────────────────────────────────┤
│ PK, FK, UK after │ Primary key, foreign key, unique key            │
│ a column         │                                                 │
└──────────────────┴─────────────────────────────────────────────────┘
```

The full diagram for the worked example is in section 4.12.

### Tools

- **Mermaid** in Markdown: diagrams live in the repo, are versioned and reviewed in pull requests.
- **dbdiagram.io**, **DrawSQL**: quick visual design, export to SQL.
- **DBeaver**, **DataGrip**, **pgAdmin**: generate a diagram from an existing database.
- **Prisma**: `prisma-erd-generator` builds a diagram from `schema.prisma` (chapter 14).

---

## 4.7 Normalization: watching a bad design break

🟢 **Essential**

**Normalization** is the process of organizing tables so that **each fact is stored exactly once**.
The easiest way to understand why is to start from a "spreadsheet" table and watch it fail.

### The starting point: one wide table

A small shop tracks orders like a spreadsheet:

```sql
CREATE DATABASE design_demo;
\c design_demo

CREATE TABLE orders_sheet (
    order_id        integer,
    order_date      date,
    customer_email  text,
    customer_name   text,
    customer_city   text,
    products        text,     -- 'KB-001 Mechanical Keyboard x1, MS-002 Wireless Mouse x2'
    order_total     numeric(10,2)
);

INSERT INTO orders_sheet VALUES
 (1001, '2026-11-02', 'asha@example.com', 'Asha Rao',   'Bengaluru', 'KB-001 Mechanical Keyboard x1, MS-002 Wireless Mouse x2', 138.99),
 (1002, '2026-11-05', 'ben@example.com',  'Ben Carter', 'Austin',    'MS-002 Wireless Mouse x1', 24.50),
 (1003, '2026-11-09', 'asha@example.com', 'Asha Rao',   'Bengaluru', 'MN-003 27-inch Monitor x1', 279.00);
```

This is roughly what a single MongoDB order document with an embedded customer and a products
array looks like, flattened. Simple questions are already hard:

- "How many Wireless Mice have we sold?" You must parse text: `'x2'` inside a string.
- "Which orders contain MS-002?" `products LIKE '%MS-002%'` works until a SKU `MS-0021` exists.
- Is `order_total` correct? Nothing checks it against the products.

### Step 1: one value per cell

Split the product list so each row is **one product in one order**:

```sql
CREATE TABLE order_lines_1nf (
    order_id        integer,
    product_sku     text,
    order_date      date,
    customer_email  text,
    customer_name   text,
    customer_city   text,
    product_name    text,
    unit_price      numeric(10,2),
    quantity        integer,
    PRIMARY KEY (order_id, product_sku)
);

INSERT INTO order_lines_1nf VALUES
 (1001, 'KB-001', '2026-11-02', 'asha@example.com', 'Asha Rao',   'Bengaluru', 'Mechanical Keyboard', 89.99,  1),
 (1001, 'MS-002', '2026-11-02', 'asha@example.com', 'Asha Rao',   'Bengaluru', 'Wireless Mouse',      24.50,  2),
 (1002, 'MS-002', '2026-11-05', 'ben@example.com',  'Ben Carter', 'Austin',    'Wireless Mouse',      24.50,  1),
 (1003, 'MN-003', '2026-11-09', 'asha@example.com', 'Asha Rao',   'Bengaluru', '27-inch Monitor',     279.00, 1);
```

Now the total is computed, not typed in:

```sql
SELECT order_id, sum(unit_price * quantity) AS order_total
FROM order_lines_1nf GROUP BY order_id ORDER BY order_id;
```

```text
 order_id | order_total
----------+-------------
     1001 |      138.99
     1002 |       24.50
     1003 |      279.00
(3 rows)
```

Better, but look at the data: Asha's name and city appear three times; "Wireless Mouse" and its
price appear twice; order 1001's date appears twice. Every duplicate is a chance to disagree.
Here are the three classic **anomalies**.

### Anomaly 1: update anomaly

Asha moves to Mumbai. Someone updates "her latest order":

```sql
UPDATE order_lines_1nf SET customer_city = 'Mumbai' WHERE order_id = 1003;

SELECT DISTINCT customer_email, customer_name, customer_city
FROM order_lines_1nf WHERE customer_email = 'asha@example.com';
```

```text
  customer_email  | customer_name | customer_city
------------------+---------------+---------------
 asha@example.com | Asha Rao      | Bengaluru
 asha@example.com | Asha Rao      | Mumbai
(2 rows)
```

The database now holds **two contradictory facts** about where Asha lives. Which one is true? No
query can tell you.

### Anomaly 2: delete anomaly

Order 1003 is cancelled and deleted:

```sql
DELETE FROM order_lines_1nf WHERE order_id = 1003;

SELECT DISTINCT product_sku, product_name FROM order_lines_1nf ORDER BY product_sku;
```

```text
 product_sku |    product_name
-------------+---------------------
 KB-001      | Mechanical Keyboard
 MS-002      | Wireless Mouse
(2 rows)
```

The **27-inch Monitor no longer exists anywhere**. Deleting an order destroyed a product, because
the product's only record lived inside that order.

### Anomaly 3: insert anomaly

The shop adds a new product before anyone has ordered it:

```sql
INSERT INTO order_lines_1nf (product_sku, product_name, unit_price)
VALUES ('DK-004', 'Standing Desk', 449.00);
```

```text
ERROR:  null value in column "order_id" of relation "order_lines_1nf" violates not-null constraint
DETAIL:  Failing row contains (null, DK-004, null, null, null, null, Standing Desk, 449.00, null).
```

You **cannot record a product without an order**. The same is true for a customer who signed up but
has not bought anything yet.

```text
┌──────────┬─────────────────────────────────┬───────────────────────┐
│ Anomaly  │ What happens                    │ Root cause            │
╞══════════╪═════════════════════════════════╪═══════════════════════╡
│ Update   │ Changing a fact in one row      │ The fact is stored    │
│          │ leaves stale copies in others   │ many times            │
├──────────┼─────────────────────────────────┼───────────────────────┤
│ Delete   │ Deleting one thing destroys an  │ Two different things  │
│          │ unrelated fact                  │ share one row         │
├──────────┼─────────────────────────────────┼───────────────────────┤
│ Insert   │ You cannot store one fact       │ Same: two things      │
│          │ without inventing another       │ share one row         │
└──────────┴─────────────────────────────────┴───────────────────────┘
```

### The fix: one table per kind of thing

```mermaid
erDiagram
    customers ||--o{ orders : places
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "appears in"
    customers {
        bigint id PK
        text email UK
        text name
        text city
    }
    orders {
        integer id PK
        bigint customer_id FK
        date ordered_on
    }
    order_items {
        integer order_id PK,FK
        text product_sku PK,FK
        integer quantity
        numeric unit_price
    }
    products {
        text sku PK
        text name
        numeric price
    }
```

```sql
CREATE TABLE customers (
    id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email  text NOT NULL UNIQUE,
    name   text NOT NULL,
    city   text
);

CREATE TABLE products (
    sku    text PRIMARY KEY,
    name   text NOT NULL,
    price  numeric(10,2) NOT NULL CHECK (price >= 0)
);

CREATE TABLE orders (
    id           integer PRIMARY KEY,
    customer_id  bigint NOT NULL REFERENCES customers(id),
    ordered_on   date   NOT NULL
);

CREATE TABLE order_items (
    order_id     integer NOT NULL REFERENCES orders(id),
    product_sku  text    NOT NULL REFERENCES products(sku),
    quantity     integer NOT NULL CHECK (quantity > 0),
    unit_price   numeric(10,2) NOT NULL,          -- price at the time of the order (see 4.9)
    PRIMARY KEY (order_id, product_sku)
);

INSERT INTO customers (email, name, city) VALUES
    ('asha@example.com', 'Asha Rao', 'Bengaluru'), ('ben@example.com', 'Ben Carter', 'Austin');
INSERT INTO products VALUES
    ('KB-001', 'Mechanical Keyboard', 89.99), ('MS-002', 'Wireless Mouse', 24.50),
    ('MN-003', '27-inch Monitor', 279.00),    ('DK-004', 'Standing Desk', 449.00);   -- no order needed
INSERT INTO orders VALUES (1001, 1, '2026-11-02'), (1002, 2, '2026-11-05'), (1003, 1, '2026-11-09');
INSERT INTO order_items VALUES
    (1001, 'KB-001', 1, 89.99), (1001, 'MS-002', 2, 24.50),
    (1002, 'MS-002', 1, 24.50), (1003, 'MN-003', 1, 279.00);
```

The insert anomaly is gone: the Standing Desk exists without any order. The original "sheet" is
still one query away:

```sql
SELECT o.id AS order_id, o.ordered_on, c.email, c.name, c.city,
       p.name AS product, oi.quantity, oi.unit_price
FROM orders o
JOIN customers c    ON c.id = o.customer_id
JOIN order_items oi ON oi.order_id = o.id
JOIN products p     ON p.sku = oi.product_sku
ORDER BY o.id, p.sku;
```

```text
 order_id | ordered_on |      email       |    name    |   city    |       product       | quantity | unit_price
----------+------------+------------------+------------+-----------+---------------------+----------+------------
     1001 | 2026-11-02 | asha@example.com | Asha Rao   | Bengaluru | Mechanical Keyboard |        1 |      89.99
     1001 | 2026-11-02 | asha@example.com | Asha Rao   | Bengaluru | Wireless Mouse      |        2 |      24.50
     1002 | 2026-11-05 | ben@example.com  | Ben Carter | Austin    | Wireless Mouse      |        1 |      24.50
     1003 | 2026-11-09 | asha@example.com | Asha Rao   | Bengaluru | 27-inch Monitor     |        1 |     279.00
(4 rows)
```

The update anomaly is gone too: Asha's city is stored once, so one `UPDATE` fixes every order:

```sql
UPDATE customers SET city = 'Mumbai' WHERE email = 'asha@example.com';
SELECT o.id, c.name, c.city FROM orders o JOIN customers c ON c.id = o.customer_id ORDER BY o.id;
```

```text
  id  |    name    |  city
------+------------+--------
 1001 | Asha Rao   | Mumbai
 1002 | Ben Carter | Austin
 1003 | Asha Rao   | Mumbai
(3 rows)
```

And questions that were hard are now trivial:

```sql
SELECT p.sku, p.name, coalesce(sum(oi.quantity), 0) AS units_sold
FROM products p
LEFT JOIN order_items oi ON oi.product_sku = p.sku
GROUP BY p.sku, p.name
ORDER BY units_sold DESC, p.sku;
```

```text
  sku   |        name         | units_sold
--------+---------------------+------------
 MS-002 | Wireless Mouse      |          3
 KB-001 | Mechanical Keyboard |          1
 MN-003 | 27-inch Monitor     |          1
 DK-004 | Standing Desk       |          0
(4 rows)
```

The delete anomaly is gone: deleting an order cannot delete a product. In fact, PostgreSQL would
now **refuse** to delete a product that appears in an order, protecting history (chapter 5).

---

## 4.8 The normal forms: 1NF, 2NF, 3NF, BCNF

🟡 **Important** — you do not need to memorize the formal definitions, but you should recognize
each problem when you see it.

The **normal forms** are a checklist of increasingly strict rules. Each one removes one kind of
duplication. The walk-through above went through them in order:

```text
┌─────────┬─────────────────────┬──────────────────────┬─────────────┐
│ Normal  │ Rule in plain       │ Violation in our     │ Fix         │
│ form    │ English             │ example              │             │
╞═════════╪═════════════════════╪══════════════════════╪═════════════╡
│ 1NF     │ Each cell holds one │ products = 'KB-001   │ One row per │
│         │ value; no repeating │ ... x1, MS-002 ...   │ order line  │
│         │ groups; rows are    │ x2'                  │             │
│         │ identifiable by a   │                      │             │
│         │ key                 │                      │             │
├─────────┼─────────────────────┼──────────────────────┼─────────────┤
│ 2NF     │ 1NF, and every      │ product_name depends │ Move them   │
│         │ non-key column      │ only on product_sku; │ to products │
│         │ depends on the      │ order_date only on   │ and orders  │
│         │ whole key (not part │ order_id             │             │
│         │ of a composite key) │                      │             │
├─────────┼─────────────────────┼──────────────────────┼─────────────┤
│ 3NF     │ 2NF, and non-key    │ customer_city        │ Move        │
│         │ columns depend only │ depends on           │ customer    │
│         │ on the key, not on  │ customer_email, not  │ facts to    │
│         │ other non-key       │ on the order         │ customers   │
│         │ columns             │                      │             │
├─────────┼─────────────────────┼──────────────────────┼─────────────┤
│ BCNF    │ Every column that   │ Rare in practice;    │ Split the   │
│         │ determines another  │ see below            │ table       │
│         │ column is a         │                      │             │
│         │ candidate key       │                      │             │
└─────────┴─────────────────────┴──────────────────────┴─────────────┘
```

### 1NF: atomic values

Not in 1NF:

```text
 order_id | products
----------+------------------------------------------
     1001 | KB-001 x1, MS-002 x2          <- a list inside one cell
```

Also a 1NF violation: **repeating columns** such as `phone1, phone2, phone3` or
`item1_sku, item1_qty, item2_sku, item2_qty`. The fix is the same: a child table with one row per
item.

> **What about arrays and JSONB?** PostgreSQL's `text[]` and `jsonb` technically put many values in
> one cell. That is acceptable when the values are a **single, self-contained attribute** you read
> and write as a whole (tags, settings). It is a 1NF problem when the items are **things with their
> own identity** that you need to join, constrain or update individually (order items, members).

### 2NF: no partial dependencies

Only relevant when the primary key is **composite**. In `order_lines_1nf` the key is
`(order_id, product_sku)`:

```text
 order_id | product_sku | order_date | product_name | quantity
           \___________/
              the key
 order_date   depends on order_id only        -> partial dependency (2NF violation)
 product_name depends on product_sku only     -> partial dependency (2NF violation)
 quantity     depends on (order_id, product_sku) -> correct
```

Every column must be a fact about **the whole key**. Quantity is a fact about "this product in this
order"; the order date is a fact about the order alone.

### 3NF: no transitive dependencies

After 2NF, `orders` could still look like this:

```text
 id   | ordered_on | customer_email   | customer_name | customer_city
------+------------+------------------+---------------+--------------
 1001 | 2026-11-02 | asha@example.com | Asha Rao      | Bengaluru
```

`customer_name` and `customer_city` depend on `customer_email`, which depends on the order: a
**transitive** dependency (`id → customer_email → customer_city`). They describe the customer, not
the order. Move them to `customers` and keep only `customer_id`.

The classic memory aid:

> Every non-key column must depend on **the key** (1NF), **the whole key** (2NF), **and nothing but
> the key** (3NF).

### BCNF: the stricter 3NF

🔵 **Optional**

**Boyce-Codd normal form** handles a rare case where a table has overlapping candidate keys.
Example: a table `(student, course, instructor)` where each instructor teaches exactly one course.
`instructor → course`, but `instructor` is not a key, so the fact "instructor X teaches course Y" is
repeated for every student. Fix: a separate `instructor_courses` table. In application schemas
designed with surrogate keys, 3NF tables are almost always already in BCNF.

There are higher normal forms (4NF, 5NF) dealing with independent multi-valued facts; they rarely
matter for application developers and are skipped here.

### How far to normalize?

**3NF is the default target** for transactional application data (users, orders, tasks). Go
further only when you see the duplication; go less far only on purpose (next section).

---

## 4.9 Denormalization: breaking the rules on purpose

🟡 **Important**

**Denormalization** means deliberately storing a fact more than once (or storing a derived value)
to make reads faster or simpler. It is a **trade-off**, not a mistake, as long as it is a conscious
decision with a plan to keep the copies consistent.

### First: "historical snapshots" are not denormalization

`order_items.unit_price` looks like a copy of `products.price`. It is not: it records **the price
at the time of the order**, which is a different fact.

```sql
UPDATE products SET price = 19.99 WHERE sku = 'MS-002';     -- a price drop today

SELECT order_id, sum(quantity * unit_price) AS charged
FROM order_items GROUP BY order_id ORDER BY order_id;
```

```text
 order_id | charged
----------+---------
     1001 |  138.99
     1002 |   24.50
     1003 |  279.00
(3 rows)
```

Old orders still show what the customer actually paid. If order items only referenced
`products.price`, changing a price would silently rewrite every past invoice. The same applies to a
shipping address on an order (where it was shipped, even if the customer moves later), a tax rate,
or an exchange rate. **Snapshot any value that must stay as it was when the event happened.**

### Common denormalization techniques

```text
┌───────────────┬───────────────────────┬──────────────┬─────────────┐
│ Technique     │ Example               │ Keeps reads  │ Consistency │
│               │                       │ fast by      │ risk        │
╞═══════════════╪═══════════════════════╪══════════════╪═════════════╡
│ Cached        │ posts.comment_count   │ Avoiding     │ Counter     │
│ counter       │                       │ count(*) on  │ drifts from │
│               │                       │ every page   │ reality     │
│               │                       │ view         │             │
├───────────────┼───────────────────────┼──────────────┼─────────────┤
│ Cached        │ orders.total (sum of  │ Avoiding a   │ Total       │
│ aggregate     │ items)                │ join + sum   │ disagrees   │
│               │                       │ for order    │ with items  │
│               │                       │ lists        │             │
├───────────────┼───────────────────────┼──────────────┼─────────────┤
│ Copied        │ comments.author_name  │ Avoiding a   │ Stale after │
│ attribute     │                       │ join to      │ a rename    │
│               │                       │ users        │             │
├───────────────┼───────────────────────┼──────────────┼─────────────┤
│ Materialized  │ Daily sales summary   │ Precomputing │ Stale until │
│ view          │ (ch 11)               │ an expensive │ refreshed   │
│               │                       │ report       │ (acceptable │
│               │                       │              │ for         │
│               │                       │              │ reports)    │
├───────────────┼───────────────────────┼──────────────┼─────────────┤
│ JSONB         │ A product's rendered  │ Reading one  │ Must be     │
│ document      │ spec sheet            │ value        │ rebuilt     │
│ column        │                       │ instead of   │ when        │
│               │                       │ many rows    │ sources     │
│               │                       │              │ change      │
├───────────────┼───────────────────────┼──────────────┼─────────────┤
│ Separate read │ Elasticsearch, a      │ Specialized  │ Replication │
│ model /       │ reporting database    │ query        │ lag; a      │
│ search index  │                       │ engines      │ second      │
│               │                       │              │ system to   │
│               │                       │              │ run         │
└───────────────┴───────────────────────┴──────────────┴─────────────┘
```

### A cached counter, and how it drifts

Using the task-manager database from section 4.12:

```sql
ALTER TABLE tasks ADD COLUMN comment_count integer NOT NULL DEFAULT 0;

-- Backfill from the real data
UPDATE tasks t SET comment_count = (SELECT count(*) FROM comments c WHERE c.task_id = t.id);
```

The application must now update the counter **in the same transaction** as every comment insert
and delete:

```sql
BEGIN;
INSERT INTO comments (task_id, author_id, body) VALUES (4, 1, 'Fixed in PR #42.');
UPDATE tasks SET comment_count = comment_count + 1 WHERE id = 4;
COMMIT;
```

But one code path (an admin script, a new endpoint, a bulk import) forgets:

```sql
INSERT INTO comments (task_id, author_id, body) VALUES (4, 3, 'Verified on Safari.');
```

A drift-detection query finds the damage:

```sql
SELECT t.id, t.comment_count AS cached, count(c.id) AS actual
FROM tasks t
LEFT JOIN comments c ON c.task_id = t.id
GROUP BY t.id
HAVING t.comment_count <> count(c.id);
```

```text
 id | cached | actual
----+--------+--------
  4 |      2 |      3
(1 row)
```

### Keeping denormalized data consistent

```text
┌───────────────────┬──────────────────┬─────────────┬───────────────┐
│ Strategy          │ How              │ Pros        │ Cons          │
╞═══════════════════╪══════════════════╪═════════════╪═══════════════╡
│ Update in the     │ UPDATE ... SET n │ Simple,     │ Every code    │
│ same transaction, │ = n + 1 next to  │ explicit    │ path must     │
│ in app code       │ the INSERT       │             │ remember      │
├───────────────────┼──────────────────┼─────────────┼───────────────┤
│ Database trigger  │ AFTER            │ Impossible  │ Hidden logic; │
│                   │ INSERT/DELETE    │ to forget   │ adds write    │
│                   │ trigger updates  │             │ cost; hot-row │
│                   │ the counter (ch  │             │ contention    │
│                   │ 11)              │             │               │
├───────────────────┼──────────────────┼─────────────┼───────────────┤
│ Generated column  │ Only for values  │ Always      │ Cannot        │
│                   │ from the same    │ correct     │ aggregate     │
│                   │ row (3.19)       │             │ other rows    │
├───────────────────┼──────────────────┼─────────────┼───────────────┤
│ Materialized view │ REFRESH          │ Correct as  │ Stale between │
│ + scheduled       │ MATERIALIZED     │ of the last │ refreshes     │
│ refresh           │ VIEW             │ refresh     │               │
│                   │ CONCURRENTLY (ch │             │               │
│                   │ 11)              │             │               │
├───────────────────┼──────────────────┼─────────────┼───────────────┤
│ Periodic          │ Run the drift    │ Safety net  │ Fixes         │
│ reconciliation    │ query; fix       │ for any     │ problems      │
│ job               │ differences      │ approach    │ after the     │
│                   │                  │             │ fact          │
└───────────────────┴──────────────────┴─────────────┴───────────────┘
```

### When to denormalize

1. **Measure first.** Start normalized. Denormalize only when a real query is too slow **after**
   proper indexing (chapter 8) and query tuning (chapter 12).
2. **Prefer read-optimized copies that can be rebuilt** (materialized views, caches, search indexes)
   over duplicated columns in core tables.
3. **Write down the source of truth** for every copied value, and how it is kept in sync.

🍃 In MongoDB, denormalization is the default and normalization is the exception. In PostgreSQL it
is the other way round; joins on indexed keys are fast, so you need far fewer copies.

---

## 4.10 Modelling patterns for real applications

🟡 **Important** — most real schemas are combinations of these patterns.

### Standard columns on every table

```sql
id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
created_at  timestamptz NOT NULL DEFAULT now(),
updated_at  timestamptz NOT NULL DEFAULT now()      -- kept current by the app or a trigger (ch 11)
```

`created_at` is invaluable for debugging, support and analytics. `DEFAULT now()` does not update
`updated_at` on `UPDATE`: you set it in your query or with a trigger.

### Lookup (reference) tables

For value lists that business users manage, or that carry extra data:

```sql
CREATE TABLE countries (
    code  char(2) PRIMARY KEY,               -- natural key: 'IN', 'US'
    name  text    NOT NULL UNIQUE
);

CREATE TABLE addresses (
    ...,
    country_code char(2) NOT NULL REFERENCES countries(code)
);
```

### Join tables with attributes

A many-to-many relationship often has data of its own. That data belongs on the join table:

```text
┌──────────────────────┬─────────────┬───────────────────────────────┐
│ Relationship         │ Join table  │ Its own attributes            │
╞══════════════════════╪═════════════╪═══════════════════════════════╡
│ Users in             │ memberships │ role, joined_at, invited_by   │
│ organizations        │             │                               │
├──────────────────────┼─────────────┼───────────────────────────────┤
│ Students in courses  │ enrollments │ enrolled_at, price_paid,      │
│                      │             │ completed_at                  │
├──────────────────────┼─────────────┼───────────────────────────────┤
│ Products in orders   │ order_items │ quantity, unit_price          │
├──────────────────────┼─────────────┼───────────────────────────────┤
│ Users following      │ follows     │ followed_at                   │
│ users                │             │                               │
└──────────────────────┴─────────────┴───────────────────────────────┘
```

When a join table gains enough attributes, it becomes a full entity with its own surrogate `id`
(like `enrollments` in the exercise), while keeping a `UNIQUE` on the pair.

### Status, and status history

A single `status` column answers "what is the state now?". To answer "when did it change and who
changed it?", add an **append-only history table**:

```sql
CREATE TABLE task_events (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    actor_id    bigint REFERENCES users(id) ON DELETE SET NULL,
    event_type  text   NOT NULL,
    from_value  text,
    to_value    text,
    created_at  timestamptz NOT NULL DEFAULT now()
);
```

Rows are only ever inserted, never updated. This also gives you an activity feed for free.

### Soft delete vs hard delete vs archive

Covered as a technique in chapter 2.17. As a design decision:

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Approach              │ Use when                                   │
╞═══════════════════════╪════════════════════════════════════════════╡
│ Hard delete (DELETE)  │ Data has no value after deletion, or       │
│                       │ privacy law requires erasure               │
├───────────────────────┼────────────────────────────────────────────┤
│ Soft delete           │ Users expect "undo" / trash; references    │
│ (deleted_at)          │ must stay valid                            │
├───────────────────────┼────────────────────────────────────────────┤
│ Archive flag or       │ The item is finished but still viewable    │
│ archived_at           │ (archived projects)                        │
├───────────────────────┼────────────────────────────────────────────┤
│ Move to an archive    │ Old rows are rarely read and slow down the │
│ table                 │ main table                                 │
└───────────────────────┴────────────────────────────────────────────┘
```

### Hierarchies (trees)

Categories with subcategories, comment threads, org charts, subtasks. The simplest model is an
**adjacency list**: a nullable foreign key to the same table.

```sql
parent_task_id bigint REFERENCES tasks(id) ON DELETE CASCADE
```

Fetching a whole tree of any depth uses a **recursive CTE** (chapter 7). Alternatives (materialized
path with the `ltree` extension, closure tables, nested sets) trade write simplicity for read speed;
start with the adjacency list.

### Polymorphic associations ("comments on many kinds of things")

Suppose reactions can be attached to articles **or** videos. Three designs:

**Option A: `target_type` + `target_id`** (common in Rails/Laravel, but weak in PostgreSQL):

```sql
CREATE TABLE reactions_poly (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    target_type  text   NOT NULL,     -- 'article' or 'video'
    target_id    bigint NOT NULL,     -- id in whichever table target_type names
    emoji        text   NOT NULL
);

INSERT INTO reactions_poly (target_type, target_id, emoji) VALUES ('article', 999, 'like');
```

```text
INSERT 0 1
```

Accepted, although article 999 does not exist. **A foreign key cannot point at "one of several
tables"**, so the database cannot protect this relationship.

**Option B: one nullable foreign key per target ("exclusive arcs")**:

```sql
CREATE TABLE reactions (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    article_id  bigint REFERENCES articles(id) ON DELETE CASCADE,
    video_id    bigint REFERENCES videos(id)   ON DELETE CASCADE,
    emoji       text   NOT NULL,
    CHECK (num_nonnulls(article_id, video_id) = 1)      -- exactly one target
);

INSERT INTO reactions (article_id, emoji) VALUES (1, 'like');            -- OK
INSERT INTO reactions (video_id, emoji)   VALUES (1, 'love');            -- OK
INSERT INTO reactions (article_id, video_id, emoji) VALUES (1, 1, 'like');
INSERT INTO reactions (emoji) VALUES ('like');
```

```text
ERROR:  new row for relation "reactions" violates check constraint "reactions_check"
ERROR:  new row for relation "reactions" violates check constraint "reactions_check"
```

Real foreign keys and cascading deletes; the `CHECK` guarantees exactly one target.

**Option C: one table per target** (`article_reactions`, `video_reactions`): simplest constraints,
but duplicated structure.

```text
┌───────────────────┬───────────┬─────────────────┬──────────────────┐
│                   │ A: type + │ B: exclusive    │ C: table per     │
│                   │ id        │ arcs            │ target           │
╞═══════════════════╪═══════════╪═════════════════╪══════════════════╡
│ Referential       │ No        │ Yes             │ Yes              │
│ integrity         │           │                 │                  │
├───────────────────┼───────────┼─────────────────┼──────────────────┤
│ Adding a new      │ No schema │ Add a column +  │ Add a table      │
│ target type       │ change    │ update the      │                  │
│                   │           │ CHECK           │                  │
├───────────────────┼───────────┼─────────────────┼──────────────────┤
│ Query "all        │ One table │ One table       │ UNION of tables  │
│ reactions by user │           │                 │                  │
│ X"                │           │                 │                  │
├───────────────────┼───────────┼─────────────────┼──────────────────┤
│ Recommended       │ Avoid     │ Yes, for a      │ When targets     │
│                   │           │ handful of      │ behave           │
│                   │           │ target types    │ differently      │
└───────────────────┴───────────┴─────────────────┴──────────────────┘
```

### Multi-tenancy (SaaS)

Most B2B apps serve many customer companies (**tenants**) from one database. Three models:

```text
┌─────────────────┬────────────────────┬────────────────┬────────────┐
│ Model           │ How                │ Pros           │ Cons       │
╞═════════════════╪════════════════════╪════════════════╪════════════╡
│ Shared tables + │ Every tenant-owned │ Simplest;      │ Every      │
│ organization_id │ row has the        │ scales to many │ query must │
│ column          │ tenant's id        │ thousands of   │ filter by  │
│                 │                    │ tenants; one   │ tenant; a  │
│                 │                    │ migration for  │ bug can    │
│                 │                    │ all            │ leak data  │
├─────────────────┼────────────────────┼────────────────┼────────────┤
│ Schema per      │ tenant_acme.tasks, │ Strong         │ Migrations │
│ tenant          │ tenant_globex.task │ separation;    │ run N      │
│                 │ s                  │ per-tenant     │ times;     │
│                 │                    │ backup/restore │ poor       │
│                 │                    │                │ beyond     │
│                 │                    │                │ hundreds   │
│                 │                    │                │ of tenants │
├─────────────────┼────────────────────┼────────────────┼────────────┤
│ Database per    │ One database (or   │ Strongest      │ Expensive; │
│ tenant          │ server) each       │ isolation;     │ complex    │
│                 │                    │ per-tenant     │ operations │
│                 │                    │ scaling        │            │
└─────────────────┴────────────────────┴────────────────┴────────────┘
```

**Shared tables with an `organization_id` column is the standard choice**, made safe by:

1. A tenant column on every tenant-owned table (or reachable through a required parent).
2. Composite foreign keys so related rows cannot belong to different tenants (section 4.12).
3. Query helpers in your data layer that always add the tenant filter.
4. Optionally, PostgreSQL **row-level security** policies as a safety net (chapter 15).

### Entity-attribute-value (EAV): an anti-pattern

```text
 entity_id | attribute | value
-----------+-----------+--------
        42 | color     | red
        42 | weight_kg | 1.5
```

EAV tries to allow "any attribute on any entity". Every value is text, nothing can be constrained,
and every query needs one join per attribute. In PostgreSQL, use **real columns** for known
attributes and a **`jsonb` column** for the truly variable ones (chapter 10).

---

## 4.11 From MongoDB documents to tables

🟢 **Essential** — this is the core skill when migrating an existing MongoDB application.

### A typical MongoDB document

```js
// posts collection
{
  _id: ObjectId("..."),
  title: "Why PostgreSQL",
  body: "...",
  author: { name: "Asha Rao", email: "asha@example.com" },   // embedded copy of the author
  tags: ["postgres", "databases"],                          // array of strings
  seo: { description: "A practical intro", noindex: false }, // small, variable sub-object
  comments: [                                               // array of sub-documents
    { user: "Ben",  text: "Great post!",              date: ISODate("2026-11-20T09:00:00Z") },
    { user: "Chen", text: "Thanks for the examples.", date: ISODate("2026-11-21T10:00:00Z") }
  ],
  publishedAt: ISODate("2026-11-20T08:00:00Z")
}
```

### Translation rules

```text
┌──────────────────────┬──────────────────────┬──────────────────────┐
│ MongoDB shape        │ PostgreSQL design    │ Why                  │
╞══════════════════════╪══════════════════════╪══════════════════════╡
│ Top-level scalar     │ Columns with proper  │ Constraints and      │
│ fields               │ types                │ indexes per field    │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Embedded copy of     │ A separate table +   │ The author is a      │
│ another entity       │ foreign key          │ thing of its own;    │
│ (author)             │                      │ avoids stale copies  │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Array of             │ Child table with one │ Comments are         │
│ sub-documents with   │ row per item + FK to │ queried, paginated,  │
│ identity (comments)  │ parent               │ edited and moderated │
│                      │                      │ individually         │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Array of simple      │ text[] column, or a  │ text[] if tags are   │
│ values (tags)        │ tags table + join    │ just labels; tables  │
│                      │ table                │ if tags have pages,  │
│                      │                      │ owners or counts     │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Small, variable      │ jsonb column, or a   │ jsonb if keys vary   │
│ sub-object (seo,     │ few columns          │ or are rarely        │
│ settings)            │                      │ queried              │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Embedded 1:1         │ Columns on the same  │ Simple,              │
│ sub-object that is   │ table                │ constrainable        │
│ always present       │ (address_line1,      │                      │
│ (address on a user)  │ city...)             │                      │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ References by        │ Foreign key column   │ Enforced by the      │
│ ObjectId             │ (bigint or uuid)     │ database             │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ _id                  │ id bigint identity,  │ Keep the old         │
│                      │ or uuid              │ ObjectId in a unique │
│                      │                      │ legacy_id column     │
│                      │                      │ during migration     │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Fields that exist on │ Nullable columns, a  │ Depends on how many  │
│ some documents only  │ 1:1 table, or jsonb  │ and how important    │
├──────────────────────┼──────────────────────┼──────────────────────┤
│ Polymorphic          │ One table per shape, │ Each table should    │
│ collections (several │ or shared columns +  │ describe one kind of │
│ shapes in one)       │ jsonb for the rest   │ thing                │
└──────────────────────┴──────────────────────┴──────────────────────┘
```

### The result

```sql
CREATE TABLE authors (
    id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email  text NOT NULL UNIQUE,
    name   text NOT NULL
);

CREATE TABLE posts (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    author_id     bigint NOT NULL REFERENCES authors(id),
    title         text   NOT NULL,
    body          text   NOT NULL,
    tags          text[] NOT NULL DEFAULT '{}',
    seo           jsonb  NOT NULL DEFAULT '{}',
    published_at  timestamptz
);

CREATE TABLE post_comments (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    post_id      bigint NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    author_name  text   NOT NULL,
    body         text   NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);
```

After loading the same data, a list query:

```sql
SELECT p.title, a.name AS author, p.tags, p.seo->>'description' AS seo_description,
       (SELECT count(*) FROM post_comments c WHERE c.post_id = p.id) AS comments
FROM posts p
JOIN authors a ON a.id = p.author_id;
```

```text
     title      |  author  |         tags         |  seo_description  | comments
----------------+----------+----------------------+-------------------+----------
 Why PostgreSQL | Asha Rao | {postgres,databases} | A practical intro |        2
(1 row)
```

### Your API can still return the same document shape

Normalized storage does not force a different API. PostgreSQL can build the nested JSON your front
end already expects, in one query:

```sql
SELECT jsonb_pretty(jsonb_build_object(
         'title',    p.title,
         'author',   jsonb_build_object('name', a.name, 'email', a.email),
         'tags',     to_jsonb(p.tags),
         'comments', (SELECT coalesce(jsonb_agg(jsonb_build_object('user', c.author_name, 'text', c.body)
                                                ORDER BY c.created_at), '[]')
                        FROM post_comments c
                       WHERE c.post_id = p.id)
       )) AS document
FROM posts p
JOIN authors a ON a.id = p.author_id
WHERE p.id = 1;
```

```text
                    document
-------------------------------------------------
 {                                              +
     "tags": [                                  +
         "postgres",                            +
         "databases"                            +
     ],                                         +
     "title": "Why PostgreSQL",                 +
     "author": {                                +
         "name": "Asha Rao",                    +
         "email": "asha@example.com"            +
     },                                         +
     "comments": [                              +
         {                                      +
             "text": "Great post!",             +
             "user": "Ben"                      +
         },                                     +
         {                                      +
             "text": "Thanks for the examples.",+
             "user": "Chen"                     +
         }                                      +
     ]                                          +
 }
(1 row)
```

(`jsonb` sorts keys by length then alphabetically; use `json_build_object` if key order matters.)
This is the best of both worlds: **store relationally, return documents**. Chapter 10 covers the
JSON functions; chapter 13 shows it from Express.

### Migration tips

- **Model first, then migrate.** Design the target schema from the domain, not by mirroring the
  collection structure.
- **Profile the real data.** MongoDB collections usually contain fields with mixed types, missing
  required fields and orphaned references. Find them before PostgreSQL's constraints reject them:
  aggregate on `{ $type: "$field" }` per field.
- **Keep `legacy_id`** (the old ObjectId as `text UNIQUE`) on migrated tables while both systems run.
- **Load parents before children**, so foreign keys are satisfied (or load everything, then add
  constraints).

---

## 4.12 Worked example: a multi-tenant task manager

🟢 **Essential** — this section applies everything above to the requirements from section 4.3.

The complete script (schema + sample data) is saved as
[sql/04-task-manager.sql](sql/04-task-manager.sql):

```bash
docker exec -i pg-learn psql -U dev -d learn < sql/04-task-manager.sql    # load / reset
docker exec -it pg-learn psql -U dev -d task_manager                      # connect
```

### ER diagram

```mermaid
erDiagram
    organizations ||--o{ memberships : "has members"
    users         ||--o{ memberships : "belongs to"
    users         ||--o| user_settings : "has"
    organizations ||--o{ projects : "owns"
    organizations ||--o{ labels : "defines"
    projects      ||--o{ tasks : "contains"
    tasks         |o--o{ tasks : "parent of"
    users         |o--o{ tasks : "assigned to"
    users         ||--o{ tasks : "created"
    tasks         ||--o{ task_labels : "tagged"
    labels        ||--o{ task_labels : "applied"
    tasks         ||--o{ comments : "has"
    users         |o--o{ comments : "wrote"
    tasks         ||--o{ task_events : "history"

    organizations {
        bigint id PK
        text name
        text slug UK
        timestamptz created_at
    }
    users {
        bigint id PK
        text email UK
        text full_name
        timestamptz created_at
    }
    user_settings {
        bigint user_id PK,FK
        text timezone
        text theme
        boolean email_notifications
    }
    memberships {
        bigint organization_id PK,FK
        bigint user_id PK,FK
        text role
        timestamptz joined_at
    }
    projects {
        bigint id PK
        bigint organization_id FK
        text name
        timestamptz archived_at
    }
    tasks {
        bigint id PK
        bigint project_id FK
        bigint parent_task_id FK
        text title
        text status
        smallint priority
        bigint assignee_id FK
        bigint created_by FK
        date due_on
        timestamptz completed_at
    }
    labels {
        bigint id PK
        bigint organization_id FK
        text name
        text color
    }
    task_labels {
        bigint task_id PK,FK
        bigint label_id PK,FK
    }
    comments {
        bigint id PK
        bigint task_id FK
        bigint author_id FK
        text body
    }
    task_events {
        bigint id PK
        bigint task_id FK
        bigint actor_id FK
        text event_type
        text from_value
        text to_value
    }
```

### Design decisions

```text
┌────────────────────┬───────────────────────────┬───────────────────┐
│ Requirement        │ Design                    │ Pattern           │
╞════════════════════╪═══════════════════════════╪═══════════════════╡
│ Users in several   │ memberships               │ N:M join table    │
│ organizations,     │ (organization_id,         │ with attributes   │
│ with a role        │ user_id, role), composite │                   │
│                    │ PK                        │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Per-user settings  │ user_settings with        │ Optional 1:1      │
│                    │ user_id as PK and FK      │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Project names      │ UNIQUE (organization_id,  │ Scoped uniqueness │
│ unique within an   │ name)                     │                   │
│ organization       │                           │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Subtasks           │ tasks.parent_task_id      │ Adjacency list    │
│                    │ REFERENCES tasks          │ (self-reference)  │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Optional assignee  │ assignee_id nullable, ON  │ Optional 1:N      │
│ who may leave      │ DELETE SET NULL           │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Creator must be    │ created_by NOT NULL,      │ Required 1:N      │
│ known              │ default delete action (NO │                   │
│                    │ ACTION: blocks the        │                   │
│                    │ delete)                   │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ A done task has a  │ CHECK ((status = 'done')  │ Cross-column rule │
│ completion time,   │ = (completed_at IS NOT    │                   │
│ and only then      │ NULL))                    │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Labels per         │ labels.organization_id +  │ N:M               │
│ organization, many │ task_labels join table    │                   │
│ per task           │                           │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Comments survive   │ author_id nullable, ON    │ Preserve content  │
│ their author       │ DELETE SET NULL           │                   │
│ leaving            │                           │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Activity history   │ task_events, append-only  │ Event / history   │
│                    │                           │ table             │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Deleting a project │ ON DELETE CASCADE down    │ Ownership cascade │
│ removes its tasks, │ the ownership chain       │                   │
│ labels links,      │                           │                   │
│ comments           │                           │                   │
└────────────────────┴───────────────────────────┴───────────────────┘
```

### The schema

```sql
CREATE TABLE organizations (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        text        NOT NULL,
    slug        text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL UNIQUE CHECK (email = lower(email)),
    full_name   text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_settings (
    user_id              bigint  PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    timezone             text    NOT NULL DEFAULT 'UTC',
    theme                text    NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    email_notifications  boolean NOT NULL DEFAULT true
);

CREATE TABLE memberships (
    organization_id  bigint      NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id          bigint      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role             text        NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
    joined_at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id, user_id)
);

CREATE TABLE projects (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id  bigint      NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name             text        NOT NULL,
    archived_at      timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (organization_id, name)
);

CREATE TABLE tasks (
    id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id      bigint      NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    parent_task_id  bigint      REFERENCES tasks(id) ON DELETE CASCADE,
    title           text        NOT NULL CHECK (length(trim(title)) > 0),
    description     text,
    status          text        NOT NULL DEFAULT 'todo'
                                CHECK (status IN ('todo', 'in_progress', 'done')),
    priority        smallint    NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 4),   -- 1 = urgent
    assignee_id     bigint      REFERENCES users(id) ON DELETE SET NULL,
    created_by      bigint      NOT NULL REFERENCES users(id),
    due_on          date,
    completed_at    timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT tasks_completed_iff_done CHECK ((status = 'done') = (completed_at IS NOT NULL)),
    CONSTRAINT tasks_not_own_parent     CHECK (parent_task_id <> id)
);

CREATE TABLE labels (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id  bigint NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name             text   NOT NULL,
    color            text   NOT NULL DEFAULT '#888888' CHECK (color ~ '^#[0-9a-f]{6}$'),
    UNIQUE (organization_id, name)
);

CREATE TABLE task_labels (
    task_id   bigint NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    label_id  bigint NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, label_id)
);

CREATE TABLE comments (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint      NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    author_id   bigint      REFERENCES users(id) ON DELETE SET NULL,
    body        text        NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
    created_at  timestamptz NOT NULL DEFAULT now(),
    edited_at   timestamptz
);

CREATE TABLE task_events (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     bigint      NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    actor_id    bigint      REFERENCES users(id) ON DELETE SET NULL,
    event_type  text        NOT NULL CHECK (event_type IN ('created', 'status_changed', 'assigned', 'commented')),
    from_value  text,
    to_value    text,
    created_at  timestamptz NOT NULL DEFAULT now()
);
```

Plus indexes for the foreign keys and main queries (all explained in chapter 8):

```sql
CREATE INDEX projects_organization_id_idx ON projects (organization_id);
CREATE INDEX memberships_user_id_idx       ON memberships (user_id);
CREATE INDEX tasks_project_id_status_idx   ON tasks (project_id, status);
CREATE INDEX tasks_assignee_id_idx         ON tasks (assignee_id) WHERE status <> 'done';
CREATE INDEX tasks_parent_task_id_idx      ON tasks (parent_task_id);
CREATE INDEX task_labels_label_id_idx      ON task_labels (label_id);
CREATE INDEX comments_task_id_idx          ON comments (task_id, created_at);
CREATE INDEX task_events_task_id_idx       ON task_events (task_id, created_at);
```

### Validating the design with real queries (step 8)

The sample data has two organizations (Acme, Globex), four users (Asha belongs to both
organizations), four projects and eight tasks. Each query below corresponds to a screen.

**Project board** (top-level tasks with assignee and labels):

```sql
SELECT t.status, t.id, t.title, t.priority, u.full_name AS assignee,
       coalesce(string_agg(l.name, ', ' ORDER BY l.name), '') AS labels
FROM tasks t
LEFT JOIN users u        ON u.id = t.assignee_id
LEFT JOIN task_labels tl ON tl.task_id = t.id
LEFT JOIN labels l       ON l.id = tl.label_id
WHERE t.project_id = 1 AND t.parent_task_id IS NULL
GROUP BY t.id, u.full_name
ORDER BY CASE t.status WHEN 'todo' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END, t.priority, t.id;
```

```text
   status    | id |            title            | priority |  assignee  |      labels
-------------+----+-----------------------------+----------+------------+------------------
 todo        |  4 | Fix broken signup link      |        1 | Ben Carter | bug, frontend
 todo        |  5 | Write SEO meta descriptions |        4 | (null)     |
 in_progress |  1 | Design new homepage         |        2 | Chen Li    | design, frontend
(3 rows)
```

**"My tasks"** for Chen in Acme, with an overdue flag (using 2026-11-28 as today):

```sql
SELECT p.name AS project, t.title, t.due_on, t.due_on < DATE '2026-11-28' AS overdue
FROM tasks t
JOIN projects p ON p.id = t.project_id
WHERE t.assignee_id = 3 AND t.status <> 'done' AND p.organization_id = 1
ORDER BY t.due_on NULLS LAST;
```

```text
     project      |        title         |   due_on   | overdue
------------------+----------------------+------------+---------
 Website Redesign | Pricing table mockup | 2026-11-27 | t
 Website Redesign | Design new homepage  | 2026-12-05 | f
(2 rows)
```

**Team workload**, including members with no open tasks:

```sql
SELECT u.full_name, m.role, count(t.id) AS open_tasks
FROM memberships m
JOIN users u ON u.id = m.user_id
LEFT JOIN projects p ON p.organization_id = m.organization_id AND p.archived_at IS NULL
LEFT JOIN tasks t    ON t.project_id = p.id AND t.assignee_id = m.user_id AND t.status <> 'done'
WHERE m.organization_id = 1
GROUP BY u.full_name, m.role
ORDER BY open_tasks DESC, u.full_name;
```

```text
 full_name  |  role  | open_tasks
------------+--------+------------
 Ben Carter | admin  |          2
 Chen Li    | member |          2
 Asha Rao   | owner  |          0
(3 rows)
```

**Subtask progress** (a self-join: `tasks` joined to itself):

```sql
SELECT parent.title,
       count(sub.id)                                    AS subtasks,
       count(sub.id) FILTER (WHERE sub.status = 'done') AS done
FROM tasks parent
JOIN tasks sub ON sub.parent_task_id = parent.id
GROUP BY parent.id, parent.title;
```

```text
        title        | subtasks | done
---------------------+----------+------
 Design new homepage |        2 |    1
(1 row)
```

**Activity history** of a task:

```sql
SELECT e.created_at, u.full_name AS actor, e.event_type, e.from_value, e.to_value
FROM task_events e
LEFT JOIN users u ON u.id = e.actor_id
WHERE e.task_id = 1
ORDER BY e.created_at;
```

```text
       created_at       |  actor   |   event_type   | from_value |  to_value
------------------------+----------+----------------+------------+-------------
 2026-11-01 10:00:00+00 | Asha Rao | created        | (null)     | (null)
 2026-11-01 10:01:00+00 | Asha Rao | assigned       | (null)     | Chen Li
 2026-11-02 09:00:00+00 | Asha Rao | commented      | (null)     | (null)
 2026-11-03 09:30:00+00 | Chen Li  | status_changed | todo       | in_progress
 2026-11-18 14:30:00+00 | Chen Li  | commented      | (null)     | (null)
(5 rows)
```

**Organization switcher** (many-to-many from the user's side):

```sql
SELECT o.name, m.role
FROM memberships m JOIN organizations o ON o.id = m.organization_id
WHERE m.user_id = 1 ORDER BY o.name;
```

```text
    name    |  role
------------+--------
 Acme Corp  | owner
 Globex Inc | member
(2 rows)
```

**Settings with defaults** (optional 1:1, defaults applied when there is no row):

```sql
SELECT u.full_name, coalesce(s.timezone, 'UTC') AS timezone, coalesce(s.theme, 'system') AS theme
FROM users u LEFT JOIN user_settings s ON s.user_id = u.id ORDER BY u.id;
```

```text
 full_name  |    timezone     | theme
------------+-----------------+--------
 Asha Rao   | Asia/Kolkata    | dark
 Ben Carter | America/Chicago | light
 Chen Li    | UTC             | system
 Dina Shah  | UTC             | system
(4 rows)
```

### Validating the rules

```sql
INSERT INTO tasks (project_id, title, status, created_by) VALUES (1, 'Bad', 'done', 1);
-- ERROR:  new row for relation "tasks" violates check constraint "tasks_completed_iff_done"

INSERT INTO memberships (organization_id, user_id) VALUES (1, 1);
-- ERROR:  duplicate key value violates unique constraint "memberships_pkey"

INSERT INTO projects (organization_id, name) VALUES (1, 'Mobile App');
-- ERROR:  duplicate key value violates unique constraint "projects_organization_id_name_key"

INSERT INTO projects (organization_id, name) VALUES (2, 'Mobile App');
-- INSERT 0 1   (the same name is fine in another organization)

INSERT INTO users (email, full_name) VALUES ('Eve@Example.com', 'Eve');
-- ERROR:  new row for relation "users" violates check constraint "users_email_check"
```

The named constraint (`tasks_completed_iff_done`) produces a much clearer error than the
auto-generated `events_check` style names; name important constraints.

### Two findings from testing (this is why step 8 exists)

**Finding 1: users cannot be deleted.**

```sql
DELETE FROM users WHERE id = 3;
```

```text
ERROR:  update or delete on table "users" violates foreign key constraint "tasks_created_by_fkey" on table "tasks"
DETAIL:  Key (id)=(3) is still referenced from table "tasks".
```

`created_by` is `NOT NULL` with the default delete action (`NO ACTION`, which blocks the delete), so anyone who ever created a task can never be
deleted. That is often **exactly right**: real SaaS apps **deactivate** users (a `deactivated_at`
column) or anonymize them, rather than deleting rows that history depends on. The point is to make
this decision consciously, during design, not discover it in production.

**Finding 2: the tenant boundary is not enforced.**

Dina belongs only to Globex. Assigning her to an Acme task should be impossible:

```sql
UPDATE tasks SET assignee_id = 4 WHERE id = 5 RETURNING id, title, assignee_id;
```

```text
 id |            title            | assignee_id
----+-----------------------------+-------------
  5 | Write SEO meta descriptions |           4
(1 row)
```

Accepted. `assignee_id REFERENCES users(id)` only checks that the user **exists**, not that they are a
member of **this organization**. The same gap exists for labels from another organization.

### Fixing the tenant gap with composite foreign keys

🟡 **Important**

Carry `organization_id` on `tasks`, and point the foreign keys at **pairs** of columns:

```sql
CREATE TABLE projects (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id  bigint NOT NULL REFERENCES organizations(id),
    name             text   NOT NULL,
    UNIQUE (id, organization_id)                -- lets other tables reference the pair
);

CREATE TABLE tasks (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organization_id  bigint NOT NULL,
    project_id       bigint NOT NULL,
    assignee_id      bigint,
    title            text   NOT NULL,
    -- the project must belong to the same organization as the task
    FOREIGN KEY (project_id, organization_id) REFERENCES projects (id, organization_id),
    -- the assignee must be a member of the task's organization
    FOREIGN KEY (organization_id, assignee_id) REFERENCES memberships (organization_id, user_id)
        ON DELETE SET NULL (assignee_id)        -- PostgreSQL 15+: only clear assignee_id
);
```

Testing it in a small separate database with two organizations (1 = Acme, 2 = Globex), two users
(1 = Asha, member of Acme; 2 = Dina, member of Globex) and one Acme project (id 1):

```sql
INSERT INTO tasks (organization_id, project_id, assignee_id, title) VALUES (1, 1, 1, 'OK: Asha is in Acme');
INSERT INTO tasks (organization_id, project_id, assignee_id, title) VALUES (1, 1, NULL, 'OK: unassigned');
INSERT INTO tasks (organization_id, project_id, assignee_id, title) VALUES (1, 1, 2, 'Dina is not in Acme');
INSERT INTO tasks (organization_id, project_id, title) VALUES (2, 1, 'Wrong org for project');
```

```text
ERROR:  insert or update on table "tasks" violates foreign key constraint "tasks_organization_id_assignee_id_fkey"
DETAIL:  Key (organization_id, assignee_id)=(1, 2) is not present in table "memberships".
ERROR:  insert or update on table "tasks" violates foreign key constraint "tasks_project_id_organization_id_fkey"
DETAIL:  Key (project_id, organization_id)=(1, 2) is not present in table "projects".
```

And when Asha leaves Acme, her tasks are unassigned automatically:

```sql
DELETE FROM memberships WHERE organization_id = 1 AND user_id = 1;
SELECT id, organization_id, assignee_id, title FROM tasks ORDER BY id;
```

```text
 id | organization_id | assignee_id |        title
----+-----------------+-------------+---------------------
  1 |               1 |      (null) | OK: Asha is in Acme
  2 |               1 |      (null) | OK: unassigned
(2 rows)
```

Notes:

- A NULL in any column of a composite foreign key skips the check (default `MATCH SIMPLE`), which
  is why an unassigned task is allowed.
- `ON DELETE SET NULL (assignee_id)` names the column to clear. Without the column list, PostgreSQL
  would try to null `organization_id` too, which is `NOT NULL`.
- The cost is one extra column on child tables. For multi-tenant SaaS, this is usually worth it:
  it turns "a bug in one query leaks data between customers" into "the database rejects the write".

---

## 4.13 Schema review checklist

🟢 **Essential** — use this before every migration that adds tables.

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Area             │ Question                                        │
╞══════════════════╪═════════════════════════════════════════════════╡
│ Purpose          │ Does each table describe exactly one kind of    │
│                  │ thing? Can you explain it in one sentence?      │
├──────────────────┼─────────────────────────────────────────────────┤
│ Keys             │ Does every table have a primary key? Surrogate  │
│                  │ bigint/uuid for entities? Natural keys declared │
│                  │ UNIQUE?                                         │
├──────────────────┼─────────────────────────────────────────────────┤
│ Relationships    │ Is every relationship a foreign key? Read aloud │
│                  │ in both directions, is the cardinality right?   │
├──────────────────┼─────────────────────────────────────────────────┤
│ Optionality      │ Is every column NOT NULL unless "unknown/none"  │
│                  │ is a real state?                                │
├──────────────────┼─────────────────────────────────────────────────┤
│ Normalization    │ Is any fact stored twice? Any comma-separated   │
│                  │ lists or repeating columns?                     │
├──────────────────┼─────────────────────────────────────────────────┤
│ Snapshots        │ Are historical values (prices, addresses,       │
│                  │ rates) copied at event time?                    │
├──────────────────┼─────────────────────────────────────────────────┤
│ Denormalization  │ Is every copied/cached value documented, with a │
│                  │ sync strategy?                                  │
├──────────────────┼─────────────────────────────────────────────────┤
│ Types            │ Right types per chapter 3 (timestamptz, numeric │
│                  │ for money, bigint keys)?                        │
├──────────────────┼─────────────────────────────────────────────────┤
│ Constraints      │ Every rule the database can enforce: UNIQUE     │
│                  │ scopes, CHECKs, cross-column rules? Named?      │
├──────────────────┼─────────────────────────────────────────────────┤
│ Delete behaviour │ For every FK: what should happen when the       │
│                  │ parent is deleted (CASCADE, SET NULL,           │
│                  │ RESTRICT)?                                      │
├──────────────────┼─────────────────────────────────────────────────┤
│ Tenancy          │ Can any row reference a row belonging to        │
│                  │ another tenant?                                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ History          │ Do you need to know who changed what, and when? │
├──────────────────┼─────────────────────────────────────────────────┤
│ Queries          │ Have you written the SQL for the main screens   │
│                  │ and reports?                                    │
├──────────────────┼─────────────────────────────────────────────────┤
│ Indexes          │ Are foreign keys and frequent filters indexed   │
│                  │ (ch 08)?                                        │
├──────────────────┼─────────────────────────────────────────────────┤
│ Naming           │ snake_case, plural tables, _id / _at / is_      │
│                  │ conventions, no reserved words?                 │
└──────────────────┴─────────────────────────────────────────────────┘
```

---

## Common mistakes

```text
┌───────────────────────┬───────────────────┬────────────────────────┐
│ Mistake               │ Consequence       │ Fix                    │
╞═══════════════════════╪═══════════════════╪════════════════════════╡
│ Mirroring MongoDB     │ No constraints,   │ Model entities and     │
│ documents as tables   │ awkward queries,  │ relationships; jsonb   │
│ (jsonb for            │ duplicated data   │ only for the variable  │
│ everything)           │                   │ part                   │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Comma-separated       │ Cannot query,     │ Child table, or text[] │
│ values or repeating   │ index or          │ for simple labels      │
│ columns (tag1, tag2,  │ constrain         │                        │
│ tag3)                 │ individual values │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Storing the same fact │ Update anomalies; │ Normalize to 3NF;      │
│ in several tables     │ contradictory     │ store once, reference  │
│                       │ data              │ by key                 │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Referencing current   │ Changing a price  │ Snapshot unit_price    │
│ prices from past      │ rewrites history  │ (and similar) on the   │
│ orders                │                   │ child row              │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Natural keys that can │ Cascading key     │ Surrogate id + UNIQUE  │
│ change (email) as     │ updates across    │ natural key            │
│ primary keys          │ tables            │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ target_type +         │ Orphaned          │ Exclusive arcs with    │
│ target_id             │ references; no FK │ CHECK                  │
│ polymorphism          │ protection        │ num_nonnulls(...) = 1, │
│                       │                   │ or a table per target  │
├───────────────────────┼───────────────────┼────────────────────────┤
│ EAV tables            │ Untyped values,   │ Real columns + jsonb   │
│                       │ unreadable        │                        │
│                       │ queries           │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Denormalizing before  │ Complexity and    │ Index and tune first;  │
│ measuring             │ drift with no     │ denormalize with a     │
│                       │ benefit           │ sync plan              │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Cached counters       │ Silent drift      │ Same-transaction       │
│ updated in "most"     │                   │ updates, triggers, and │
│ code paths            │                   │ a reconciliation query │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Not deciding delete   │ Surprise errors   │ Choose CASCADE / SET   │
│ behaviour             │ or surprise data  │ NULL / RESTRICT per FK │
│                       │ loss              │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Tenant id only on     │ Cross-tenant data │ Tenant column +        │
│ some tables,          │ leaks             │ composite FKs (+ RLS)  │
│ unchecked across      │                   │                        │
│ relations             │                   │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Designing tables      │ Missing columns   │ Write the main queries │
│ without writing the   │ and relationships │ during design          │
│ queries               │ found after       │                        │
│                       │ launch            │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ A god table with 80   │ Unclear meaning;  │ Split by entity, or    │
│ nullable columns      │ many NULL-related │ 1:1 tables for         │
│                       │ bugs              │ optional groups        │
└───────────────────────┴───────────────────┴────────────────────────┘
```

---

## Best practices

1. **Start from the domain**: entities, attributes, relationships. Then check against the screens.
2. **Draw the ER diagram** (Mermaid in the repo) and review it before writing migrations.
3. **Surrogate primary keys** (`bigint` identity) for entities; natural keys as `UNIQUE` constraints.
4. **Normalize to 3NF** by default; each fact in exactly one place.
5. **Snapshot historical values** on event rows (order prices, shipping addresses).
6. **Denormalize only after measuring**, and document the source of truth and sync strategy.
7. **Join tables carry relationship data** (role, quantity, joined_at).
8. **Decide delete behaviour for every foreign key** during design.
9. **Prefer deactivation over deletion** for users and other records that history depends on.
10. **For SaaS, put the tenant id on tenant-owned tables** and enforce boundaries with composite FKs.
11. **Name important constraints** so errors and logs explain themselves.
12. **Validate the design by writing the real queries** before the first migration.

---

## Key takeaways

- Relational design starts from **facts and relationships**, not from screens; queries assemble any
  shape you need.
- Process: requirements → entities → attributes → relationships → keys → normalize → constraints →
  validate with queries → indexes → review.
- Use **surrogate keys** for entities and declare natural keys `UNIQUE`.
- Relationships have **cardinality** (1:1, 1:N, N:M) and **optionality** (which becomes NULL / NOT NULL).
  1:N = FK on the many side; N:M = join table; 1:1 = unique FK.
- **ER diagrams** in crow's foot notation (`||--o{`) are the main design-review artefact; Mermaid
  keeps them in the repo.
- Duplicated facts cause **update, delete and insert anomalies**; normalization removes them.
- **1NF**: one value per cell. **2NF**: depend on the whole key. **3NF**: depend on nothing but the
  key. 3NF is the everyday target.
- **Historical snapshots are not denormalization**: past orders keep their prices.
- **Denormalize deliberately**, after measuring, with a consistency strategy and a drift check.
- Patterns: lookup tables, join tables with attributes, status history, adjacency lists, exclusive
  arcs for polymorphism, shared tables with a tenant id for SaaS. Avoid EAV.
- MongoDB documents translate into **parent tables + child tables + a few array/jsonb columns**, and
  PostgreSQL can still return the original JSON shape.
- **Composite foreign keys** can enforce tenant boundaries in the database.

---

## Practical exercise

Design the database for an **online course platform** (think Udemy, simplified).

**Requirements:**

1. Users can be students, instructors, or both.
2. Courses belong to one category (categories are managed by admins). A course has a title, a
   unique URL slug, a price with currency, and is either a draft or published (with a publish time).
3. A course can have several instructors, each with a role: `lead`, `instructor` or `assistant`.
4. A course has ordered **sections**; each section has ordered **lessons**. Lesson positions must be
   unique within their section. A lesson is a `video`, `article` or `quiz`; videos must have a
   duration.
5. Students **enroll** in courses. Record when, and **what they paid** (prices change, coupons
   exist). A student can enroll in a course only once.
6. Track which lessons each enrolled student has completed.
7. Students can review a course **only if they are enrolled**, at most once, with a rating from 1 to 5.

**Tasks:**

- Draw the ER diagram (Mermaid).
- Write the `CREATE TABLE` statements.
- Insert sample data and write three queries:
  - **Q1.** The outline of a course: sections and lessons in order, with video length in minutes.
  - **Q2.** The catalogue: each course with its number of students, average rating and instructors
    (lead first).
  - **Q3.** Each student's progress per course: lessons completed out of the total.
- Prove that the rules hold: a review without enrollment, a video without duration, a duplicate
  lesson position and a duplicate enrollment must all fail.

<details>
<summary><strong>Show solution</strong></summary>

**ER diagram:**

```mermaid
erDiagram
    categories ||--o{ courses : "classifies"
    courses ||--|{ course_instructors : "taught by"
    users ||--o{ course_instructors : "teaches"
    courses ||--o{ sections : "has"
    sections ||--o{ lessons : "has"
    courses ||--o{ enrollments : "has"
    users ||--o{ enrollments : "enrolls"
    enrollments ||--o{ lesson_progress : "tracks"
    lessons ||--o{ lesson_progress : "completed in"
    enrollments ||--o| reviews : "may leave"
```

**Schema:**

```sql
CREATE DATABASE courses;
\c courses

CREATE TABLE users (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text        NOT NULL UNIQUE CHECK (email = lower(email)),
    full_name   text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE categories (                                -- admin-managed lookup table
    id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name  text NOT NULL UNIQUE,
    slug  text NOT NULL UNIQUE
);

CREATE TABLE courses (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id   bigint        NOT NULL REFERENCES categories(id),
    title         text          NOT NULL,
    slug          text          NOT NULL UNIQUE,
    price         numeric(10,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
    currency      char(3)       NOT NULL DEFAULT 'USD',
    published_at  timestamptz,                           -- NULL = draft
    created_at    timestamptz   NOT NULL DEFAULT now()
);

CREATE TABLE course_instructors (                        -- N:M with an attribute
    course_id  bigint NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    user_id    bigint NOT NULL REFERENCES users(id),
    role       text   NOT NULL DEFAULT 'instructor' CHECK (role IN ('lead', 'instructor', 'assistant')),
    PRIMARY KEY (course_id, user_id)
);

CREATE TABLE sections (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id  bigint   NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    title      text     NOT NULL,
    position   smallint NOT NULL CHECK (position > 0),
    UNIQUE (course_id, position)
);

CREATE TABLE lessons (
    id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    section_id        bigint   NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
    title             text     NOT NULL,
    kind              text     NOT NULL CHECK (kind IN ('video', 'article', 'quiz')),
    position          smallint NOT NULL CHECK (position > 0),
    duration_seconds  integer  CHECK (duration_seconds > 0),
    UNIQUE (section_id, position),
    CHECK (kind <> 'video' OR duration_seconds IS NOT NULL)   -- "if video then duration"
);

CREATE TABLE enrollments (                               -- join table promoted to an entity
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    course_id     bigint        NOT NULL REFERENCES courses(id),
    student_id    bigint        NOT NULL REFERENCES users(id),
    price_paid    numeric(10,2) NOT NULL CHECK (price_paid >= 0),   -- snapshot
    enrolled_at   timestamptz   NOT NULL DEFAULT now(),
    completed_at  timestamptz,
    UNIQUE (course_id, student_id)
);

CREATE TABLE lesson_progress (
    enrollment_id  bigint      NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
    lesson_id      bigint      NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    completed_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (enrollment_id, lesson_id)
);

CREATE TABLE reviews (
    course_id   bigint      NOT NULL,
    student_id  bigint      NOT NULL,
    rating      smallint    NOT NULL CHECK (rating BETWEEN 1 AND 5),
    body        text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (course_id, student_id),                 -- at most one review per student per course
    FOREIGN KEY (course_id, student_id)                  -- must be enrolled
        REFERENCES enrollments (course_id, student_id) ON DELETE CASCADE
);
```

**Sample data:**

```sql
INSERT INTO users (email, full_name) VALUES
    ('asha@example.com', 'Asha Rao'), ('ben@example.com', 'Ben Carter'),
    ('chen@example.com', 'Chen Li'),  ('dina@example.com', 'Dina Shah');
INSERT INTO categories (name, slug) VALUES ('Databases', 'databases'), ('Web Development', 'web-development');
INSERT INTO courses (category_id, title, slug, price, published_at) VALUES
    (1, 'PostgreSQL for Full Stack Engineers', 'postgresql-for-fullstack', 49.00, '2026-10-01 09:00+00'),
    (2, 'React Performance',                   'react-performance',        39.00, '2026-11-01 09:00+00');
INSERT INTO course_instructors VALUES (1, 1, 'lead'), (1, 2, 'assistant'), (2, 2, 'lead');
INSERT INTO sections (course_id, title, position) VALUES
    (1, 'Getting started', 1), (1, 'Writing queries', 2), (2, 'Rendering', 1);
INSERT INTO lessons (section_id, title, kind, position, duration_seconds) VALUES
    (1, 'Why PostgreSQL?',          'video',   1, 420),
    (1, 'Installing with Docker',   'article', 2, NULL),
    (2, 'SELECT basics',            'video',   1, 900),
    (2, 'Filtering rows',           'video',   2, 780),
    (2, 'Quiz: SELECT',             'quiz',    3, NULL),
    (3, 'Why components re-render', 'video',   1, 600);
INSERT INTO enrollments (course_id, student_id, price_paid, enrolled_at) VALUES
    (1, 3, 49.00, '2026-10-05 10:00+00'),
    (1, 4, 29.00, '2026-10-20 10:00+00'),     -- used a coupon
    (2, 3, 39.00, '2026-11-02 10:00+00');
INSERT INTO lesson_progress (enrollment_id, lesson_id, completed_at) VALUES
    (1, 1, '2026-10-05 11:00+00'), (1, 2, '2026-10-06 11:00+00'), (1, 3, '2026-10-08 11:00+00'),
    (2, 1, '2026-10-21 09:00+00');
INSERT INTO reviews (course_id, student_id, rating, body) VALUES
    (1, 3, 5, 'Clear and practical.'), (1, 4, 4, 'Great examples.');
```

**Q1. Course outline:**

```sql
SELECT s.position AS sec, s.title AS section, l.position AS pos, l.title AS lesson, l.kind,
       round(l.duration_seconds / 60.0) AS minutes
FROM sections s
JOIN lessons l ON l.section_id = s.id
WHERE s.course_id = 1
ORDER BY s.position, l.position;
```

```text
 sec |     section     | pos |         lesson         |  kind   | minutes
-----+-----------------+-----+------------------------+---------+---------
   1 | Getting started |   1 | Why PostgreSQL?        | video   |       7
   1 | Getting started |   2 | Installing with Docker | article |  (null)
   2 | Writing queries |   1 | SELECT basics          | video   |      15
   2 | Writing queries |   2 | Filtering rows         | video   |      13
   2 | Writing queries |   3 | Quiz: SELECT           | quiz    |  (null)
(5 rows)
```

`/ 60.0` avoids integer division (chapter 2).

**Q2. Catalogue:**

```sql
SELECT c.title,
       (SELECT count(*) FROM enrollments e WHERE e.course_id = c.id)            AS students,
       (SELECT round(avg(r.rating), 1) FROM reviews r WHERE r.course_id = c.id) AS avg_rating,
       (SELECT string_agg(u.full_name, ', ' ORDER BY ci.role = 'lead' DESC, u.full_name)
          FROM course_instructors ci
          JOIN users u ON u.id = ci.user_id
         WHERE ci.course_id = c.id)                                             AS instructors
FROM courses c
ORDER BY c.id;
```

```text
                title                | students | avg_rating |     instructors
-------------------------------------+----------+------------+----------------------
 PostgreSQL for Full Stack Engineers |        2 |        4.5 | Asha Rao, Ben Carter
 React Performance                   |        1 |     (null) | Ben Carter
(2 rows)
```

`ORDER BY ci.role = 'lead' DESC` sorts the boolean `true` first. Ordering by `role` alone would sort
alphabetically and put `assistant` before `lead`. (An enum type, with values declared in the right
order, would also solve this; chapter 3.14.) Each subquery is evaluated per course; chapter 6 shows
how to write the same with joins, and chapter 7 with CTEs.

**Q3. Progress:**

```sql
SELECT u.full_name, c.title,
       count(lp.lesson_id) AS done,
       (SELECT count(*) FROM lessons l JOIN sections s ON s.id = l.section_id
         WHERE s.course_id = c.id) AS total
FROM enrollments e
JOIN users u   ON u.id = e.student_id
JOIN courses c ON c.id = e.course_id
LEFT JOIN lesson_progress lp ON lp.enrollment_id = e.id
GROUP BY e.id, u.full_name, c.id, c.title
ORDER BY u.full_name, c.title;
```

```text
 full_name |                title                | done | total
-----------+-------------------------------------+------+-------
 Chen Li   | PostgreSQL for Full Stack Engineers |    3 |     5
 Chen Li   | React Performance                   |    0 |     1
 Dina Shah | PostgreSQL for Full Stack Engineers |    1 |     5
(3 rows)
```

**Bonus: revenue uses the snapshot, not the list price:**

```sql
SELECT c.title, c.price AS list_price, sum(e.price_paid) AS revenue
FROM courses c JOIN enrollments e ON e.course_id = c.id
GROUP BY c.id ORDER BY c.id;
```

```text
                title                | list_price | revenue
-------------------------------------+------------+---------
 PostgreSQL for Full Stack Engineers |      49.00 |   78.00
 React Performance                   |      39.00 |   39.00
(2 rows)
```

Dina's coupon (29.00) is reflected; `2 x 49.00` would have been wrong.

**The rules hold:**

```sql
INSERT INTO reviews (course_id, student_id, rating) VALUES (2, 4, 5);
-- ERROR:  insert or update on table "reviews" violates foreign key constraint "reviews_course_id_student_id_fkey"
-- DETAIL:  Key (course_id, student_id)=(2, 4) is not present in table "enrollments".

INSERT INTO lessons (section_id, title, kind, position) VALUES (1, 'Untimed video', 'video', 3);
-- ERROR:  new row for relation "lessons" violates check constraint "lessons_check"

INSERT INTO sections (course_id, title, position) VALUES (1, 'Duplicate position', 2);
-- ERROR:  duplicate key value violates unique constraint "sections_course_id_position_key"

INSERT INTO enrollments (course_id, student_id, price_paid) VALUES (1, 3, 49.00);
-- ERROR:  duplicate key value violates unique constraint "enrollments_course_id_student_id_key"
```

**Design notes:**

- `reviews` references `enrollments (course_id, student_id)`: a composite foreign key to a `UNIQUE`
  pair enforces "only enrolled students can review", the same technique as the tenant fix in 4.12.
- `price_paid` is a snapshot (4.9); `courses.price` is today's list price.
- `enrollments` has its own `id` because other tables (`lesson_progress`) reference it; the pair stays
  `UNIQUE`.
- `lesson_progress` references the enrollment, not the student, so progress disappears with the
  enrollment and cannot exist for a course the student is not in. It does **not** prevent recording
  a lesson from a different course; closing that gap would need the composite-key technique again
  (or a trigger). Decide whether the extra column is worth it.
- Reordering lessons with `UNIQUE (section_id, position)` needs care (swapping 1 and 2 temporarily
  violates uniqueness). Chapter 5 shows deferrable constraints, which solve this.

</details>

---

## Related files

- Previous: [03-Data-Types.md](03-Data-Types.md)
- Next: [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md)
- Joins (including self-joins and LEFT JOIN patterns used here): [06-Joins-and-Subqueries.md](06-Joins-and-Subqueries.md)
- Recursive CTEs for task trees: [07-CTEs-and-Window-Functions.md](07-CTEs-and-Window-Functions.md)
- Indexes for this schema: [08-Indexes.md](08-Indexes.md)
- JSONB and building JSON responses: [10-JSON-and-JSONB.md](10-JSON-and-JSONB.md)
- Triggers for counters and `updated_at`, materialized views: [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)
- Row-level security for multi-tenancy: [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)
- Full e-commerce design: [17-Real-World-Database-Project.md](17-Real-World-Database-Project.md)

**Sources**

- PostgreSQL docs, Data Definition (constraints, foreign keys, schemas) — <https://www.postgresql.org/docs/17/ddl.html>
- Foreign keys, MATCH SIMPLE, ON DELETE SET NULL (column list, PostgreSQL 15+) — <https://www.postgresql.org/docs/17/ddl-constraints.html#DDL-CONSTRAINTS-FK>
- E. F. Codd, *A Relational Model of Data for Large Shared Data Banks* (1970) — <https://doi.org/10.1145/362384.362685>
- William Kent, *A Simple Guide to Five Normal Forms in Relational Database Theory* (1983) — <https://www.bkent.net/Doc/simple5.htm>
- Mermaid entity-relationship diagram syntax — <https://mermaid.js.org/syntax/entityRelationshipDiagram.html>
- MongoDB data modelling (embedding vs referencing), for comparison — <https://www.mongodb.com/docs/manual/data-modeling/>
- PostgreSQL wiki, "Don't Do This" — <https://wiki.postgresql.org/wiki/Don't_Do_This>
