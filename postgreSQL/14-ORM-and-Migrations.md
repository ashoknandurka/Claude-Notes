# Chapter 14 — ORMs and Migrations

> **Goal of this chapter:** use the two most popular TypeScript data tools, **Prisma** and **Drizzle**, on the
> same shop schema as chapter 13, and understand exactly what SQL they produce. You will define schemas, generate
> and review migrations, write the migrations generators cannot write, seed data idempotently, avoid N+1 queries
> and lost updates, handle errors, recover from failed migrations, adopt an existing database, and rename columns
> without losing data. Everything was run against PostgreSQL 17: the example projects are
> [examples/14-prisma/](examples/14-prisma/) and [examples/14-drizzle/](examples/14-drizzle/), and the chapter
> reports **eight surprises** found while building them.
>
> **Prerequisites:** [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md) (pools, transactions, error
> codes, § 13.17 migrations), [09-Transactions.md](09-Transactions.md) (lost updates),
> [08-Indexes.md](08-Indexes.md).
> **Next:** [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)

---

## Table of contents

- [14.1 Setup](#141-setup)
- [14.2 What an ORM does for you (and what it does not)](#142-what-an-orm-does-for-you-and-what-it-does-not)
- [14.3 Prisma: configuration and schema](#143-prisma-configuration-and-schema)
- [14.4 Prisma: the first migration, reviewed](#144-prisma-the-first-migration-reviewed)
- [14.5 Prisma Client: queries and types](#145-prisma-client-queries-and-types)
- [14.6 Prisma: relations and N+1](#146-prisma-relations-and-n1)
- [14.7 Prisma: transactions and concurrency](#147-prisma-transactions-and-concurrency)
- [14.8 Prisma: errors and raw SQL](#148-prisma-errors-and-raw-sql)
- [14.9 Drizzle: schema and migrations](#149-drizzle-schema-and-migrations)
- [14.10 Drizzle: queries, relations and transactions](#1410-drizzle-queries-relations-and-transactions)
- [14.11 Drizzle: errors and raw SQL](#1411-drizzle-errors-and-raw-sql)
- [14.12 Prisma vs Drizzle](#1412-prisma-vs-drizzle)
- [14.13 The migration workflow](#1413-the-migration-workflow)
- [14.14 Hand-written migrations](#1414-hand-written-migrations)
- [14.15 Renames and destructive changes](#1415-renames-and-destructive-changes)
- [14.16 Failed migrations and drift](#1416-failed-migrations-and-drift)
- [14.17 Adopting an existing database](#1417-adopting-an-existing-database)
- [14.18 Seed data](#1418-seed-data)
- [14.19 ORMs in production](#1419-orms-in-production)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 14.1 Setup

🟢 **Essential**

```text
┌──────────────────────┬─────────┬───────────────────────────────────┐
│ Package              │ Version │ Notes                             │
╞══════════════════════╪═════════╪═══════════════════════════════════╡
│ prisma,              │ 7.10.1  │ Stable line; "latest" on npm was  │
│ @prisma/client       │         │ an 8.0 release candidate          │
├──────────────────────┼─────────┼───────────────────────────────────┤
│ @prisma/adapter-pg   │ 7.10.1  │ Prisma 7 talks to PostgreSQL      │
│                      │         │ through the pg driver             │
├──────────────────────┼─────────┼───────────────────────────────────┤
│ drizzle-orm          │ 0.45.4  │ Stable line (1.0 in beta)         │
├──────────────────────┼─────────┼───────────────────────────────────┤
│ drizzle-kit          │ 0.31.11 │ Drizzle's migration CLI           │
├──────────────────────┼─────────┼───────────────────────────────────┤
│ pg                   │ 8.23.1  │ Same driver as chapter 13         │
├──────────────────────┼─────────┼───────────────────────────────────┤
│ Node.js              │ 22      │ Prisma 7 needs 20.19+; Node 18 is │
│                      │         │ not supported                     │
└──────────────────────┴─────────┴───────────────────────────────────┘
```

```bash
# PostgreSQL: the pg-learn container from 00-README.md section 6
docker exec pg-learn psql -U dev -d learn -c 'CREATE DATABASE shop_prisma' -c 'CREATE DATABASE shop_drizzle'

cd examples/14-prisma
npm install
export DATABASE_URL=postgresql://dev:devpassword@localhost:5432/shop_prisma
npx prisma generate && npm run migrate:deploy && npm run seed && npm run demo

cd ../14-drizzle
npm install
export DATABASE_URL=postgresql://dev:devpassword@localhost:5432/shop_drizzle
npm run migrate && npm run seed && npm run demo
```

Both projects model the chapter 13 shop: `customers`, `products`, `orders` (with a status enum) and
`order_items`, with the same seed data (KB-001 keyboard 89.99, MS-002 mouse 24.50, MN-003 monitor 279.00 with
stock **2**, DK-004 desk, CB-005 cable).

⚠️ **Docker note:** the Prisma CLI needs OpenSSL for its migration engine. Slim Node images (`node:22-slim`) do
not include it; Prisma warns "Prisma failed to detect the libssl/openssl version". Install `openssl` in the image.

---

## 14.2 What an ORM does for you (and what it does not)

🟢 **Essential**

```mermaid
flowchart TD
    subgraph Your code
      S[Schema in code<br/>schema.prisma / schema.ts]
      Q[Typed queries<br/>prisma.product.findMany / db.select]
    end
    S -->|generate| M[SQL migration files]
    S -->|generate types| T[TypeScript types]
    M -->|migrate deploy| DB[(PostgreSQL)]
    Q -->|SQL + parameters| D[pg driver / pool]
    D --> DB
```

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ An ORM gives you         │ It does not give you                    │
╞══════════════════════════╪═════════════════════════════════════════╡
│ Types for rows and query │ Knowledge of what SQL is efficient      │
│ results                  │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Generated migrations     │ Safe migrations: renames, locks, data   │
│ from schema changes      │ changes need you                        │
├──────────────────────────┼─────────────────────────────────────────┤
│ Relations loaded with    │ Protection from N+1 if you loop         │
│ include / with           │ yourself                                │
├──────────────────────────┼─────────────────────────────────────────┤
│ Parameterized queries by │ Safety in raw / unsafe helpers          │
│ default                  │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Transactions with a      │ Protection from lost updates            │
│ callback                 │ (read-then-write)                       │
├──────────────────────────┼─────────────────────────────────────────┤
│ One API across databases │ Full PostgreSQL features (CHECK,        │
│                          │ triggers, partial indexes...)           │
│                          │ everywhere                              │
└──────────────────────────┴─────────────────────────────────────────┘
```

Everything from chapter 13 still applies underneath: one pool per process, statements per connection,
transactions on one connection, SQLSTATE error codes. Prisma 7 and Drizzle both run on top of `pg` in these
examples.

### 🍃 MongoDB comparison

```text
┌───────────────────────┬────────────────────┬───────────────────────┐
│ Mongoose              │ Prisma             │ Drizzle               │
╞═══════════════════════╪════════════════════╪═══════════════════════╡
│ new Schema({...}) in  │ schema.prisma (own │ pgTable() in          │
│ JS                    │ language)          │ TypeScript            │
├───────────────────────┼────────────────────┼───────────────────────┤
│ No migrations         │ prisma migrate     │ drizzle-kit generate  │
│ (schemaless DB)       │ (SQL files)        │ (SQL files)           │
├───────────────────────┼────────────────────┼───────────────────────┤
│ populate()            │ include / select   │ with (relational API) │
│                       │                    │ or joins              │
├───────────────────────┼────────────────────┼───────────────────────┤
│ Model.find({ price: { │ findMany({ where:  │ select().from(t).wher │
│ $lt: 100 } })         │ { price: { lt: 100 │ e(lt(t.price, '100')) │
│                       │ } } })             │                       │
├───────────────────────┼────────────────────┼───────────────────────┤
│ session.withTransacti │ $transaction(async │ db.transaction(async  │
│ on()                  │ (tx) => ...)       │ (tx) => ...)          │
├───────────────────────┼────────────────────┼───────────────────────┤
│ Validation in the     │ Constraints in the │ Constraints in the    │
│ schema                │ database           │ database              │
└───────────────────────┴────────────────────┴───────────────────────┘
```

Prisma's API will feel familiar to Mongoose users (objects describe queries); Drizzle reads like SQL. The largest
new habit is **migrations**: in MongoDB, documents simply change shape over time; in PostgreSQL, every structural
change is a reviewed, versioned SQL script.

---

## 14.3 Prisma: configuration and schema

🟢 **Essential**

Prisma 7 splits configuration in two files.

```ts
// prisma.config.ts: where the schema and migrations live, and how the CLI connects.
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // process.env (not env()) so that `prisma generate` also works in CI builds without a database URL.
    url: process.env.DATABASE_URL,
  },
});
```

⚠️ `prisma init` generated a config with `env('DATABASE_URL')` from `prisma/config` (and an `import "dotenv/config"`
for a package it did not install). `env()` throws when the variable is missing:

```text
Failed to load config file "..." as a TypeScript/JavaScript module.
Error: PrismaConfigEnvError: Cannot resolve environment variable: DATABASE_URL.
```

That breaks `prisma generate` in a CI build step that has no database. `process.env.DATABASE_URL` does not.

The schema, in Prisma's own language (`prisma/schema.prisma`, excerpt):

```prisma
generator client {
  provider        = "prisma-client"
  output          = "../src/generated/prisma"
  previewFeatures = ["relationJoins"]
}

datasource db {
  provider = "postgresql"
}

enum OrderStatus {
  pending
  paid
  shipped
  cancelled

  @@map("order_status")
}

model Customer {
  id        BigInt   @id @default(autoincrement())
  email     String   @unique
  fullName  String   @map("full_name")
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz
  orders    Order[]

  @@map("customers")
}

model Product {
  id         BigInt      @id @default(autoincrement())
  sku        String      @unique
  name       String
  price      Decimal     @db.Decimal(10, 2)
  stock      Int         @default(0)
  tags       String[]    @default([])
  createdAt  DateTime    @default(now()) @map("created_at") @db.Timestamptz
  updatedAt  DateTime    @updatedAt @map("updated_at") @db.Timestamptz
  orderItems OrderItem[]

  @@index([createdAt(sort: Desc), id(sort: Desc)])
  // Created by a hand-written migration; declared here so Prisma does not drop it.
  @@index([name(ops: raw("gin_trgm_ops"))], type: Gin, map: "products_name_trgm_idx")
  @@map("products")
}

model Order {
  id         BigInt      @id @default(autoincrement())
  customerId BigInt      @map("customer_id")
  status     OrderStatus @default(pending)
  placedAt   DateTime    @default(now()) @map("placed_at") @db.Timestamptz
  customer   Customer    @relation(fields: [customerId], references: [id])
  items      OrderItem[]

  @@index([customerId, placedAt(sort: Desc)])
  @@map("orders")
}

model OrderItem {
  orderId   BigInt  @map("order_id")
  productId BigInt  @map("product_id")
  quantity  Int
  unitPrice Decimal @map("unit_price") @db.Decimal(10, 2)
  order     Order   @relation(fields: [orderId], references: [id], onDelete: Cascade)
  product   Product @relation(fields: [productId], references: [id])

  @@id([orderId, productId])
  @@index([productId])
  @@map("order_items")
}
```

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Syntax                        │ Meaning                            │
╞═══════════════════════════════╪════════════════════════════════════╡
│ model Product ...             │ Model name in code, table name in  │
│ @@map("products")             │ the database                       │
├───────────────────────────────┼────────────────────────────────────┤
│ fullName ...                  │ camelCase field, snake_case column │
│ @map("full_name")             │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ @db.Timestamptz,              │ Exact PostgreSQL type (default     │
│ @db.Decimal(10, 2)            │ DateTime is timestamp(3) WITHOUT   │
│                               │ time zone)                         │
├───────────────────────────────┼────────────────────────────────────┤
│ customer Customer             │ Foreign key; customer is a virtual │
│ @relation(fields, references) │ relation field, not a column       │
├───────────────────────────────┼────────────────────────────────────┤
│ orders Order[]                │ The other side of the relation; no │
│                               │ column                             │
├───────────────────────────────┼────────────────────────────────────┤
│ @updatedAt                    │ Prisma Client sets the value on    │
│                               │ update; the database does not      │
├───────────────────────────────┼────────────────────────────────────┤
│ @@id([orderId, productId])    │ Composite primary key              │
├───────────────────────────────┼────────────────────────────────────┤
│ @@index / @unique             │ Indexes and unique indexes         │
└───────────────────────────────┴────────────────────────────────────┘
```

⚠️ Always add `@db.Timestamptz`: a plain `DateTime` becomes `timestamp(3)` **without** time zone (chapter 3).

The client is generated into your source tree:

```text
$ npx prisma generate
✔ Generated Prisma Client (7.10.1) to ./src/generated/prisma in 69ms
```

In Prisma 7, `migrate dev` does **not** run `generate` for you (the folder did not exist after the first
migration), so run it after every schema change and in CI. `src/generated/` is git-ignored.

The client (`src/db.ts`) uses a driver adapter around a `pg` pool:

```ts
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL!, max: 10 });

export const prisma = new PrismaClient({
  adapter,
  log: process.env.LOG_SQL ? [{ emit: 'event', level: 'query' }] : [],
});

if (process.env.LOG_SQL) {
  prisma.$on('query', (e) => console.log(`[sql] ${e.query}  params=${e.params}`));
}
```

Create **one** `PrismaClient` per process, exactly like one `pg.Pool` (chapter 13.4).

---

## 14.4 Prisma: the first migration, reviewed

🟢 **Essential**

```text
$ npx prisma migrate dev --name init
Applying migration `20261129165158_init`

The following migration(s) have been created and applied from new schema changes:

prisma/migrations/
  └─ 20261129165158_init/
    └─ migration.sql

Your database is now in sync with your schema.
```

Generated SQL (excerpt):

```sql
-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('pending', 'paid', 'shipped', 'cancelled');

-- CreateTable
CREATE TABLE "products" (
    "id" BIGSERIAL NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "products_sku_key" ON "products"("sku");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id")
    REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

**Read every generated migration** like code in a pull request. Compared with the hand-written schema of chapter
13:

```text
┌────────────────────┬──────────────────────────┬────────────────────┐
│ Observation        │ Consequence              │ What to do         │
╞════════════════════╪══════════════════════════╪════════════════════╡
│ BIGSERIAL, not     │ Works; older style       │ Acceptable         │
│ GENERATED ... AS   │ (chapter 9.20)           │                    │
│ IDENTITY           │                          │                    │
├────────────────────┼──────────────────────────┼────────────────────┤
│ tags TEXT[] has no │ String[] in Prisma, but  │ Add SET NOT NULL   │
│ NOT NULL           │ NULL allowed in the      │ by hand            │
│                    │ database                 │                    │
├────────────────────┼──────────────────────────┼────────────────────┤
│ updated_at has no  │ Raw SQL updates and      │ Trigger (chapter   │
│ default and no     │ other apps do not change │ 11) if other       │
│ trigger            │ it                       │ writers exist      │
├────────────────────┼──────────────────────────┼────────────────────┤
│ No CHECK           │ Negative prices and      │ Hand-written       │
│ constraints        │ stock allowed            │ migration (below)  │
├────────────────────┼──────────────────────────┼────────────────────┤
│ ON UPDATE CASCADE  │ Harmless with immutable  │ Acceptable         │
│ on foreign keys    │ ids                      │                    │
├────────────────────┼──────────────────────────┼────────────────────┤
│ UNIQUE as unique   │ Same effect; constraint  │ Acceptable         │
│ index, not         │ name products_sku_key    │                    │
│ constraint         │                          │                    │
└────────────────────┴──────────────────────────┴────────────────────┘
```

### Adding what Prisma cannot express

```text
$ npx prisma migrate dev --create-only --name add_checks
Prisma Migrate created the following migration without applying it 20261129165213_add_checks
You can now edit it and apply it by running prisma migrate dev.
```

The file contains only `-- This is an empty migration.` Write the SQL yourself:

```sql
-- Prisma's schema language cannot express these, so they are written by hand.
-- (Created with: prisma migrate dev --create-only --name add_checks, then edited.)
-- BEGIN/COMMIT: Prisma does not run migrations in a transaction; this makes the file all-or-nothing.
BEGIN;
ALTER TABLE "customers" ADD CONSTRAINT "customers_email_lowercase" CHECK (email = lower(email));
ALTER TABLE "products"  ADD CONSTRAINT "products_price_non_negative" CHECK (price >= 0);
ALTER TABLE "products"  ADD CONSTRAINT "products_stock_non_negative" CHECK (stock >= 0);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_positive" CHECK (quantity > 0);
ALTER TABLE "products"  ALTER COLUMN "tags" SET NOT NULL;
COMMIT;
```

Then `npx prisma migrate dev` applies it. Prisma **ignores** CHECK constraints when comparing (the diff between the
database and the schema stays empty), so they survive future migrations. Indexes are different (section 14.14).

Applied migrations are recorded in a table:

```sql
SELECT migration_name, finished_at IS NOT NULL AS done, applied_steps_count FROM _prisma_migrations ORDER BY started_at;
```

```text
      migration_name       | done | applied_steps_count
---------------------------+------+---------------------
 20261129165158_init       | t    |                   1
 20261129165213_add_checks | t    |                   1
(2 rows)
```

---

## 14.5 Prisma Client: queries and types

🟢 **Essential**

### Types: BigInt and Decimal

```ts
const kb = await prisma.product.findUniqueOrThrow({ where: { sku: 'KB-001' } });
console.log(typeof kb.id, kb.id, kb.price.constructor.name, kb.price.toString(), kb.price.mul(3).toString());
JSON.stringify(kb);
```

```text
bigint 1n Decimal2 89.99 269.97
JSON.stringify(product): Do not know how to serialize a BigInt
```

```text
┌────────────────┬────────────────┬──────────────┬───────────────────┐
│ PostgreSQL     │ Prisma         │ pg (chapter  │ Drizzle           │
│                │                │ 13)          │                   │
╞════════════════╪════════════════╪══════════════╪═══════════════════╡
│ bigint         │ BigInt (JS     │ string       │ number or bigint  │
│                │ bigint)        │              │ (mode)            │
├────────────────┼────────────────┼──────────────┼───────────────────┤
│ numeric(10,2)  │ Decimal object │ string       │ string "24.50"    │
│                │                │ "24.50"      │                   │
├────────────────┼────────────────┼──────────────┼───────────────────┤
│ timestamptz    │ Date           │ Date         │ Date (or string   │
│                │                │              │ mode)             │
├────────────────┼────────────────┼──────────────┼───────────────────┤
│ text[]         │ string[]       │ string[]     │ string[]          │
├────────────────┼────────────────┼──────────────┼───────────────────┤
│ enum           │ string union   │ string       │ string union type │
│                │ type           │              │                   │
└────────────────┴────────────────┴──────────────┴───────────────────┘
```

Two consequences for APIs:

- `res.json(product)` **throws** with BigInt fields. Convert in a response mapper (`id: Number(p.id)` or
  `String(p.id)`), or use `Int` ids when values stay small.
- `Decimal` serializes through `toJSON()` as a string **without trailing zeros**: 24.50 becomes `"24.5"`. Use
  `price.toFixed(2)` in responses when the format matters. `Decimal` keeps arithmetic exact
  (`kb.price.mul(3)` = `269.97`).

### Filtering, sorting and selecting

```ts
await prisma.product.findMany({
  where: { price: { lt: 100 }, tags: { has: 'mice' } },
  select: { sku: true, name: true, price: true },
  orderBy: { price: 'asc' },
});
```

```text
[ { "sku": "MS-002", "name": "Wireless Mouse", "price": "24.5" } ]
```

`select` fetches only the listed columns (like a column list in SQL); without it, Prisma selects every scalar
field. `tags: { has: ... }` compiles to the array operator `@>` / `= ANY`.

### Nested writes

One call creates the order and its items, inside one transaction:

```ts
const order = await prisma.order.create({
  data: {
    customer: { connect: { email: 'asha@example.com' } },
    items: { create: [
      { product: { connect: { sku: 'KB-001' } }, quantity: 2, unitPrice: '89.99' },
      { product: { connect: { sku: 'MS-002' } }, quantity: 1, unitPrice: '24.50' },
    ] },
  },
  include: { items: { include: { product: { select: { sku: true } } } }, customer: { select: { fullName: true } } },
});
```

```text
{
  "id": "1n", "customerId": "1n", "status": "pending", "placedAt": "2026-11-29T16:53:18.299Z",
  "items": [
    { "orderId": "1n", "productId": "2n", "quantity": 1, "unitPrice": "24.5", "product": { "sku": "MS-002" } },
    { "orderId": "1n", "productId": "1n", "quantity": 2, "unitPrice": "89.99", "product": { "sku": "KB-001" } }
  ],
  "customer": { "fullName": "Asha Rao" }
}
```

(`"1n"` is how the demo prints BigInt values.) `connect` looks up related rows by a unique field, so you do not
need the ids first.

### Cursor pagination

```ts
await prisma.product.findMany({ take: 2, skip: 1, cursor: { id: 3n }, orderBy: { id: 'asc' } });
```

`cursor` + `skip: 1` means "after the row with id 3": keyset pagination (chapter 13.11) in one query. Use a
unique, ordered column (or composite) as the cursor.

---

## 14.6 Prisma: relations and N+1

🟢 **Essential**

The demo logs every SQL statement Prisma sends (`log: [{ emit: 'event', level: 'query' }]`), with 10 customers:

```ts
// ❌ N+1: one query for the list, one more per customer
const customers = await prisma.customer.findMany();
for (const c of customers) await prisma.order.findMany({ where: { customerId: c.id } });

// ✅ include: Prisma loads the relations itself
await prisma.customer.findMany({ include: { orders: { include: { items: true } } } });
```

```text
## N+1 loop: 11 queries
  SELECT "t0"."id", "t0"."email", "t0"."full_name" AS "fullName", ... FROM "customers" AS "t0"
  SELECT "t0"."id", "t0"."customer_id" AS "customerId", ... FROM "orders" AS "t0" WHERE "t0"."customer_i...
  ... (10 times)

## include (join strategy): 1 queries
  SELECT "t0"."id", "t0"."email", ..., "Customer_orders"."__prisma_data__" AS "orders" FROM ...

## include (query strategy): 3 queries
  SELECT ... FROM "customers" WHERE 1=1 OFFSET $1
  SELECT ... FROM "orders" WHERE "orders"."customer_id" IN ($1,$2,$3,$4, ...
  SELECT ... FROM "order_items" WHERE "order_item...
```

```text
┌─────────────────────────┬────────────────────────┬─────────────────┐
│ Strategy                │ How                    │ Queries for     │
│                         │                        │ customers,      │
│                         │                        │ orders, items   │
╞═════════════════════════╪════════════════════════╪═════════════════╡
│ N+1 loop (your code)    │ One query per parent   │ 1 + N (11 for   │
│                         │ row                    │ 10 customers)   │
├─────────────────────────┼────────────────────────┼─────────────────┤
│ relationLoadStrategy:   │ One query per relation │ 3, whatever N   │
│ 'query'                 │ level, WHERE fk IN     │ is              │
│                         │ (...)                  │                 │
├─────────────────────────┼────────────────────────┼─────────────────┤
│ relationLoadStrategy:   │ One SQL statement with │ 1               │
│ 'join'                  │ LATERAL joins and JSON │                 │
│                         │ aggregation            │                 │
└─────────────────────────┴────────────────────────┴─────────────────┘
```

The `join` strategy requires `previewFeatures = ["relationJoins"]` in Prisma 7.10; without it, the option is
rejected (`Unknown argument relationLoadStrategy`) and `include` uses the query strategy. With the preview
feature, `join` is the default. Both strategies are fine; the **loop** is the problem (chapter 12.12 measured
108 ms vs 5 ms for this pattern).

⚠️ ORMs make N+1 easy to write by accident: a `map` over results that calls the ORM, a GraphQL resolver per field,
or a helper that loads "just one thing". Turn on query logging in development and count.

---

## 14.7 Prisma: transactions and concurrency

🟢 **Essential**

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Form                            │ Use                              │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Nested write (create with       │ Parent + children in one call;   │
│ items: { create })              │ automatically one transaction    │
├─────────────────────────────────┼──────────────────────────────────┤
│ prisma.$transaction([q1, q2])   │ Several independent operations,  │
│                                 │ all or nothing                   │
├─────────────────────────────────┼──────────────────────────────────┤
│ prisma.$transaction(async (tx)  │ Interactive: read, decide,       │
│ => ...)                         │ write; use tx for every call     │
└─────────────────────────────────┴──────────────────────────────────┘
```

Interactive transactions keep a connection and its locks for the whole callback (default timeout 5 s): no HTTP
calls or emails inside (chapter 13.12).

### ⚠️ A transaction does not prevent lost updates

Six customers try to buy the last 2 monitors (MN-003, stock 2) at the same moment:

```ts
// ❌ Read, check in JavaScript, write back the computed value
async function buyNaive() {
  return prisma.$transaction(async (tx) => {
    const p = await tx.product.findUniqueOrThrow({ where: { sku: 'MN-003' } });
    if (p.stock < 1) throw new Error('out of stock');
    await tx.product.update({ where: { id: p.id }, data: { stock: p.stock - 1 } });
  });
}

// ✅ Check and write in ONE statement: UPDATE ... WHERE stock >= 1
async function buyAtomic() {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.product.updateMany({
      where: { sku: 'MN-003', stock: { gte: 1 } },
      data: { stock: { decrement: 1 } },
    });
    if (count === 0) throw new Error('out of stock');
    // ... create the order and its items with tx here ...
  });
}
```

Three runs:

```text
naive : 5 sales succeeded, 1 refused, stock now 0
atomic: 2 sales succeeded, 4 refused, stock now 0
naive : 5 sales succeeded, 1 refused, stock now 0
atomic: 2 sales succeeded, 4 refused, stock now 0
naive : 6 sales succeeded, 0 refused, stock now 0
atomic: 2 sales succeeded, 4 refused, stock now 0
```

The naive version sold **5 or 6 monitors from a stock of 2**. Each transaction read `stock = 2` (READ COMMITTED
snapshot), and each wrote its own computed value: the classic lost update (chapter 9.14). Being inside
`$transaction` did not help. The atomic version lets PostgreSQL check and decrement in one `UPDATE`, under the row
lock: exactly 2 sales.

```text
┌─────────────────────────────┬──────────────────┬───────────────────┐
│ Pattern in Prisma           │ SQL              │ Safe under        │
│                             │                  │ concurrency       │
╞═════════════════════════════╪══════════════════╪═══════════════════╡
│ update({ data: { stock:     │ SET stock = 1 (a │ No                │
│ p.stock - 1 } }) after a    │ constant)        │                   │
│ read                        │                  │                   │
├─────────────────────────────┼──────────────────┼───────────────────┤
│ update({ data: { stock: {   │ SET stock =      │ Yes, but can go   │
│ decrement: 1 } } })         │ stock - 1        │ below 0 without a │
│                             │                  │ CHECK             │
├─────────────────────────────┼──────────────────┼───────────────────┤
│ updateMany({ where: {       │ ... WHERE stock  │ Yes; count tells  │
│ stock: { gte: 1 } }, data:  │ >= 1             │ success           │
│ { decrement } })            │                  │                   │
├─────────────────────────────┼──────────────────┼───────────────────┤
│ $queryRaw SELECT ... FOR    │ Row lock         │ Yes               │
│ UPDATE, then update         │ (chapter 13.12)  │                   │
├─────────────────────────────┼──────────────────┼───────────────────┤
│ isolationLevel:             │ Serializable     │ Yes, with retries │
│ 'Serializable' + retry      │ (chapter 9.13)   │                   │
└─────────────────────────────┴──────────────────┴───────────────────┘
```

The `CHECK (stock >= 0)` from the hand-written migration is the last line of defence either way.

---

## 14.8 Prisma: errors and raw SQL

🟡 **Important**

### Error codes

```text
## P2002 (duplicate SKU)
{
  "code": "P2002",
  "message": "Unique constraint failed on the constraint: `products_sku_key`",
  "meta": {
    "driverAdapterError": {
      "name": "DriverAdapterError",
      "cause": {
        "originalCode": "23505",
        "originalMessage": "duplicate key value violates unique constraint \"products_sku_key\"",
        "kind": "UniqueConstraintViolation",
        "constraint": { "index": "products_sku_key" },
        "table": "products"
      }
    },
    "modelName": "Product"
  }
}

## check violation (stock below 0)
{
  "name": "PrismaClientKnownRequestError",
  "code": "P2039",
  "message": "Database error. Code: `23514`. Message: `new row for relation \"products\" violates check constraint \"products_stock_non_negative\"`",
  "meta": { "driverAdapterError": { "cause": { "originalCode": "23514", ...,
    "detail": "Failing row contains (5, CB-005, USB-C Cable, 9.99, -9500, {cables}, ...)." } } }
}

## not found (update of a missing row)
{ "code": "P2025", "message": "... No record was found for an update." }
```

```text
┌──────────┬───────────────────────────┬────────────┬────────────────┐
│ Prisma   │ Meaning                   │ SQLSTATE   │ HTTP           │
│ code     │                           │            │                │
╞══════════╪═══════════════════════════╪════════════╪════════════════╡
│ P2002    │ Unique constraint failed  │ 23505      │ 409            │
├──────────┼───────────────────────────┼────────────┼────────────────┤
│ P2003    │ Foreign key constraint    │ 23503      │ 409 / 422      │
│          │ failed                    │            │                │
├──────────┼───────────────────────────┼────────────┼────────────────┤
│ P2025    │ Required record not found │ none       │ 404            │
│          │ (update, delete, OrThrow) │            │                │
├──────────┼───────────────────────────┼────────────┼────────────────┤
│ P2039    │ Other database error      │ 23514 and  │ Depends on the │
│          │ (here: CHECK)             │ others     │ original code  │
├──────────┼───────────────────────────┼────────────┼────────────────┤
│ P2028    │ Transaction API error     │ none       │ 503            │
│          │ (e.g. timeout)            │            │                │
└──────────┴───────────────────────────┴────────────┴────────────────┘
```

Map errors in one function like chapter 13.13: `if (e instanceof Prisma.PrismaClientKnownRequestError)`, switch on
`e.code`, and read the constraint name from `e.meta.driverAdapterError.cause` for precise messages. Never send
`detail` to clients: it contains the **whole row**.

### Raw SQL

```ts
const q = "x' OR '1'='1";
// ✅ Tagged template: ${q} becomes $1
const safe = await prisma.$queryRaw`SELECT sku FROM products WHERE name = ${q}`;
// ❌ String: injection
const unsafe = await prisma.$queryRawUnsafe(`SELECT sku FROM products WHERE name = '${q}'`);
```

```text
{ "safe": 0, "unsafe": 5 }
```

`$queryRawUnsafe` returned **all 5 products**. Use `$queryRaw` / `$executeRaw` (tagged templates) and
`Prisma.sql` / `Prisma.join` to compose fragments; use the `Unsafe` variants only with parameters
(`$queryRawUnsafe('... WHERE name = $1', q)`).

Raw SQL is the right tool for reports. Its results use the same type mapping:

```ts
const rows = await prisma.$queryRaw`
  SELECT t.tag, count(*) AS n, sum(oi.quantity * oi.unit_price) AS revenue
  FROM order_items oi JOIN products p ON p.id = oi.product_id, unnest(p.tags) AS t(tag)
  GROUP BY t.tag ORDER BY revenue DESC`;
```

```text
[ { "tag": "keyboards", "n": "1n", "nType": "bigint", "revenue": "179.98" },
  { "tag": "bestseller", "n": "1n", "nType": "bigint", "revenue": "179.98" },
  { "tag": "mice", "n": "1n", "nType": "bigint", "revenue": "24.5" } ]
```

`count(*)` came back as a JS `bigint`; cast in SQL (`count(*)::int`) when you want a number.

---

## 14.9 Drizzle: schema and migrations

🟢 **Essential**

Drizzle's schema is TypeScript, and reads like `CREATE TABLE` (`src/schema.ts`, excerpt):

```ts
import { relations, sql } from 'drizzle-orm';
import {
  bigint, check, index, integer, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core';

export const orderStatus = pgEnum('order_status', ['pending', 'paid', 'shipped', 'cancelled']);

export const products = pgTable('products', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  price: numeric('price', { precision: 10, scale: 2 }).notNull(),          // string in JS: exact
  stock: integer('stock').notNull().default(0),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => [
  uniqueIndex('products_sku_key').on(t.sku),
  index('products_created_at_id_idx').on(t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
  check('products_price_non_negative', sql`${t.price} >= 0`),
  check('products_stock_non_negative', sql`${t.stock} >= 0`),
]);

export const orders = pgTable('orders', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  customerId: bigint('customer_id', { mode: 'number' }).notNull().references(() => customers.id),
  status: orderStatus('status').notNull().default('pending'),
  placedAt: timestamp('placed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('orders_customer_id_placed_at_idx').on(t.customerId, t.placedAt.desc().nullsFirst())]);

// Relations are for the relational query API (db.query...). They do not create constraints.
export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(customers, { fields: [orders.customerId], references: [customers.id] }),
  items: many(orderItems),
}));
```

```ts
// drizzle.config.ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',                                   // generated SQL migrations
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,                                       // ask before destructive statements (push)
});
```

```ts
// src/db.ts: Drizzle wraps a normal pg.Pool
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
export const db = drizzle(pool, { schema, logger: !!process.env.LOG_SQL });
```

### Generating and applying migrations

```text
$ npx drizzle-kit generate --name init
4 tables
customers 4 columns 1 indexes 0 fks
order_items 4 columns 1 indexes 2 fks
orders 4 columns 1 indexes 1 fks
products 8 columns 2 indexes 0 fks

[✓] Your SQL migration file ➜ drizzle/0000_init.sql 🚀
```

```sql
CREATE TABLE "products" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "products_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"price" numeric(10, 2) NOT NULL,
	"stock" integer DEFAULT 0 NOT NULL,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_price_non_negative" CHECK ("products"."price" >= 0),
	CONSTRAINT "products_stock_non_negative" CHECK ("products"."stock" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "products_sku_key" ON "products" USING btree ("sku");
```

Identity columns, CHECK constraints and `NOT NULL` arrays come straight from the schema. Drizzle keeps a JSON
**snapshot** of the schema per migration in `drizzle/meta/` and diffs the next schema against it (not against the
database). Commit the whole `drizzle/` folder.

Apply with `npx drizzle-kit migrate`, or programmatically at deploy time:

```ts
// src/migrate.ts
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './db.js';

try {
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('migrations applied');
} catch (err: any) {
  console.error('migration failed:', err.cause?.message ?? err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
```

Applied migrations are recorded in `drizzle.__drizzle_migrations` (a separate schema) with a hash per file.

### ⚠️ Surprise: `.desc()` indexes are `NULLS LAST`

The first version used `.on(t.createdAt.desc(), t.id.desc())`, which generated:

```sql
CREATE INDEX "products_created_at_id_idx" ON "products" USING btree ("created_at" DESC NULLS LAST,"id" DESC NULLS LAST);
```

But `ORDER BY created_at DESC` in PostgreSQL means `DESC NULLS FIRST` (chapter 8). The index order does not match
the query, so the planner cannot use it for the sort. With 50,000 products:

```sql
EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY ON)
SELECT id FROM products ORDER BY created_at DESC, id DESC LIMIT 20;
```

```text
 Limit (actual rows=20 loops=1)
   ->  Sort (actual rows=20 loops=1)
         Sort Key: created_at DESC, id DESC
         Sort Method: top-N heapsort  Memory: 25kB
         ->  Seq Scan on products (actual rows=50000 loops=1)
 Planning Time: 0.031 ms
 Execution Time: 8.616 ms
```

With `ORDER BY created_at DESC NULLS LAST, id DESC NULLS LAST` (matching the index):

```text
 Limit (actual rows=20 loops=1)
   ->  Index Only Scan using products_created_at_id_idx on products (actual rows=20 loops=1)
         Heap Fetches: 20
 Planning Time: 0.076 ms
 Execution Time: 0.045 ms
```

Drizzle's own `orderBy(desc(products.createdAt))` produces `order by "products"."created_at" desc` (checked with
`.toSQL()`), so the mismatch hits Drizzle queries too. The fix is `.desc().nullsFirst()` in the index; drizzle-kit
generated the next migration:

```sql
DROP INDEX "orders_customer_id_placed_at_idx";--> statement-breakpoint
DROP INDEX "products_created_at_id_idx";--> statement-breakpoint
CREATE INDEX "orders_customer_id_placed_at_idx" ON "orders" USING btree ("customer_id","placed_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "products_created_at_id_idx" ON "products" USING btree ("created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);
```

Prisma's `sort: Desc` generates plain `DESC` (NULLS FIRST), which matches.

---

## 14.10 Drizzle: queries, relations and transactions

🟢 **Essential**

All outputs below come from `npm run demo`, which logs every statement (`logger: true`).

### Types

```text
## types number 1 string 89.99 true
```

`bigint(..., { mode: 'number' })` gives numbers, `numeric` gives exact strings, `timestamp` gives `Date`.

### The SQL-like builder

```ts
await db.select({ sku: products.sku, name: products.name, price: products.price })
  .from(products)
  .where(and(lt(products.price, '100'), arrayContains(products.tags, ['mice'])))
  .orderBy(asc(products.price));
```

```text
Query: select "sku", "name", "price" from "products" where ("products"."price" < $1 and "products"."tags" @> $2)
       order by "products"."price" asc -- params: ["100", "{\"mice\"}"]
[ { "sku": "MS-002", "name": "Wireless Mouse", "price": "24.50" } ]
```

Every value is a parameter. `.toSQL()` shows the statement without running it:

```text
{ sql: 'select "id" from "products" order by "products"."created_at" desc, "products"."id" desc limit $1', params: [ 20 ] }
```

Joins and aggregates are written as in SQL:

```ts
await db.select({
  customer: customers.fullName,
  orders: sql<number>`count(distinct ${orders.id})::int`,
  total: sql<string>`coalesce(sum(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::text`,
})
  .from(customers)
  .leftJoin(orders, eq(orders.customerId, customers.id))
  .leftJoin(orderItems, eq(orderItems.orderId, orders.id))
  .groupBy(customers.id)
  .orderBy(customers.id);
```

```text
[ { "customer": "Asha Rao", "orders": 1, "total": "204.48" },
  { "customer": "Ben Carter", "orders": 0, "total": "0" } ]
```

`sql<number>` only declares the TypeScript type; the cast (`::int`, `::text`) decides what `pg` returns.

### Transactions

```ts
const order = await db.transaction(async (tx) => {
  const [o] = await tx.insert(orders).values({ customerId: 1 }).returning();
  await tx.insert(orderItems).values([
    { orderId: o.id, productId: 1, quantity: 2, unitPrice: '89.99' },
    { orderId: o.id, productId: 2, quantity: 1, unitPrice: '24.50' },
  ]);
  const updated = await tx.update(products).set({ stock: sql`${products.stock} - 2` })
    .where(and(eq(products.id, 1), gte(products.stock, 2))).returning({ stock: products.stock });
  if (updated.length === 0) tx.rollback();       // throws, rolls back
  return o;
});
```

```text
Query: begin
Query: insert into "orders" ("id", "customer_id", "status", "placed_at") values (default, $1, default, default) returning ... -- params: [1]
Query: insert into "order_items" (...) values ($1, $2, $3, $4), ($5, $6, $7, $8) -- params: [1, 1, 2, "89.99", 1, 2, 1, "24.50"]
Query: update "products" set "stock" = "products"."stock" - 2, "updated_at" = $1 where ("products"."id" = $2 and "products"."stock" >= $3) returning "stock" -- params: ["2026-11-29T16:56:12.838Z", 1, 2]
Query: commit
```

Note the atomic `WHERE stock >= 2` (section 14.7), and `updated_at` set by `$onUpdate` in the application (like
Prisma's `@updatedAt`, not a database trigger). Isolation levels:
`db.transaction(fn, { isolationLevel: 'serializable' })`.

### The relational query API

With `relations()` defined, `db.query` loads nested data in **one** statement (`LEFT JOIN LATERAL` + JSON):

```ts
await db.query.orders.findMany({
  columns: { id: true, status: true },
  with: {
    customer: { columns: { fullName: true } },
    items: { columns: { quantity: true, unitPrice: true }, with: { product: { columns: { sku: true } } } },
  },
});
```

```text
Query: select "orders"."id", "orders"."status", "orders_customer"."data" as "customer", "orders_items"."data" as "items"
       from "orders" "orders" left join lateral (select json_build_array("orders_customer"."full_name") ...
[ { "id": 1, "status": "pending", "customer": { "fullName": "Asha Rao" },
    "items": [ { "quantity": 2, "unitPrice": "89.99", "product": { "sku": "KB-001" } },
               { "quantity": 1, "unitPrice": "24.5", "product": { "sku": "MS-002" } } ] } ]
```

⚠️ The relational API returned `"24.5"`, while the builder returned `"24.50"` for the same column: the value
travels through JSON as a number. Format money explicitly in responses.

---

## 14.11 Drizzle: errors and raw SQL

🟡 **Important**

```text
## duplicate
{
  "name": "DrizzleQueryError",
  "message": "Failed query: insert into \"products\" (\"id\", \"sku\", ...) values (default, $1, $2, $3, default, default, default, default)",
  "causeName": "DatabaseError",
  "code": "23505",
  "constraint": "products_sku_key"
}
```

Drizzle wraps the driver error in a `DrizzleQueryError` whose message is the **SQL**; the original `pg`
`DatabaseError` (with `code`, `constraint`, `detail`) is in `err.cause`. The chapter 13 error mapper works if you
unwrap first:

```ts
import { DrizzleQueryError } from 'drizzle-orm/errors';

const httpErr = toHttpError(err instanceof DrizzleQueryError ? err.cause : err);
```

### `sql` vs `sql.raw`

```ts
const q = "x' OR '1'='1";
await db.select({ sku: products.sku }).from(products).where(sql`${products.name} = ${q}`);   // ✅
await db.select({ sku: products.sku }).from(products).where(sql.raw(`name = '${q}'`));      // ❌
```

```text
Query: select "sku" from "products" where "products"."name" = $1 -- params: ["x' OR '1'='1"]
Query: select "sku" from "products" where name = 'x' OR '1'='1'
{ "safe": 0, "unsafe": 5 }
```

`sql` turns `${value}` into a parameter and `${column}` into a quoted identifier. `sql.raw` pastes text: same
rule as `$queryRawUnsafe`.

---

## 14.12 Prisma vs Drizzle

🟡 **Important**

```text
┌──────────────────┬──────────────────────────┬──────────────────────┐
│                  │ Prisma 7                 │ Drizzle 0.45         │
╞══════════════════╪══════════════════════════╪══════════════════════╡
│ Schema           │ schema.prisma (own       │ TypeScript (pgTable) │
│                  │ language)                │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Code generation  │ prisma generate (client  │ None: types inferred │
│                  │ in src/generated)        │ from the schema      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Query style      │ Objects: findMany({      │ SQL-like builder +   │
│                  │ where, include })        │ relational API       │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Relations        │ Built into models        │ relations() for      │
│                  │                          │ db.query; joins      │
│                  │                          │ anytime              │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Migrations       │ Diff of migration        │ Diff of last         │
│ generated from   │ history (shadow DB) vs   │ snapshot vs schema   │
│                  │ schema                   │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ CHECK            │ Not in schema:           │ check() in schema    │
│ constraints      │ hand-written SQL         │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Identity columns │ BIGSERIAL                │ GENERATED ALWAYS AS  │
│                  │ (autoincrement)          │ IDENTITY             │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Migrations run   │ No (write BEGIN/COMMIT   │ Yes, all pending     │
│ in a transaction │ yourself)                │ migrations in one    │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ CREATE INDEX     │ Works                    │ Fails (inside a      │
│ CONCURRENTLY in  │                          │ transaction)         │
│ a migration      │                          │                      │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Renames          │ Generated as DROP + ADD  │ Interactive prompt:  │
│                  │ (data loss)              │ rename or create     │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ bigint / numeric │ bigint / Decimal object  │ number or bigint /   │
│ in JS            │                          │ string               │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Errors           │ PrismaClientKnownRequest │ DrizzleQueryError,   │
│                  │ Error, P-codes           │ pg error in cause    │
├──────────────────┼──────────────────────────┼──────────────────────┤
│ Raw SQL          │ $queryRaw tagged         │ sql template,        │
│                  │ template                 │ anywhere in a query  │
└──────────────────┴──────────────────────────┴──────────────────────┘
```

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Choose           │ When                                            │
╞══════════════════╪═════════════════════════════════════════════════╡
│ Prisma           │ Teams that want a high-level API, strong        │
│                  │ conventions, Prisma Studio, and mostly CRUD     │
├──────────────────┼─────────────────────────────────────────────────┤
│ Drizzle          │ Teams fluent in SQL who want typed SQL, full    │
│                  │ PostgreSQL features in the schema, no codegen   │
├──────────────────┼─────────────────────────────────────────────────┤
│ Raw pg / Kysely  │ Reporting-heavy or performance-critical code,   │
│ (chapter 13)     │ or small services                               │
├──────────────────┼─────────────────────────────────────────────────┤
│ Mixed            │ ORM for CRUD + raw SQL for reports, bulk work   │
│                  │ and locking (very common)                       │
└──────────────────┴─────────────────────────────────────────────────┘
```

Both are good choices. The skills that matter more than the tool: reading the generated SQL, reviewing migrations,
and knowing where transactions and locks are needed.

---

## 14.13 The migration workflow

🟢 **Essential**

```mermaid
flowchart LR
    A[Edit schema] --> B["Generate migration<br/>prisma migrate dev --create-only<br/>drizzle-kit generate"]
    B --> C[Read and edit the SQL]
    C --> D[Apply locally + run tests]
    D --> E[Pull request:<br/>schema + migration reviewed]
    E --> F[CI: fresh DB,<br/>apply all migrations, tests]
    F --> G["Deploy: migrate deploy /<br/>migrate.ts, then start new code"]
```

```text
┌─────────────────────┬────────────────┬─────────────────────────────┐
│ Command             │ Environment    │ What it does                │
╞═════════════════════╪════════════════╪═════════════════════════════╡
│ prisma migrate dev  │ Development    │ Diffs, creates a migration, │
│                     │ only           │ applies it; may offer to    │
│                     │                │ reset the database          │
├─────────────────────┼────────────────┼─────────────────────────────┤
│ prisma migrate dev  │ Development    │ Creates the file without    │
│ --create-only       │                │ applying, so you can edit   │
│                     │                │ it                          │
├─────────────────────┼────────────────┼─────────────────────────────┤
│ prisma migrate      │ CI, staging,   │ Applies pending migration   │
│ deploy              │ production     │ files; never generates or   │
│                     │                │ resets                      │
├─────────────────────┼────────────────┼─────────────────────────────┤
│ prisma migrate      │ Anywhere       │ Lists applied and pending   │
│ status              │                │ migrations                  │
├─────────────────────┼────────────────┼─────────────────────────────┤
│ prisma migrate      │ Development    │ Drops the database and      │
│ reset               │ only           │ reapplies everything (no    │
│                     │                │ seed in Prisma 7)           │
├─────────────────────┼────────────────┼─────────────────────────────┤
│ prisma db push /    │ Prototypes     │ Changes the database to     │
│ drizzle-kit push    │ only           │ match the schema without    │
│                     │                │ migration files             │
├─────────────────────┼────────────────┼─────────────────────────────┤
│ drizzle-kit         │ Development    │ Writes the next SQL file    │
│ generate            │                │ from the schema diff        │
├─────────────────────┼────────────────┼─────────────────────────────┤
│ drizzle-kit migrate │ CI, staging,   │ Applies pending files       │
│ / migrate()         │ production     │                             │
├─────────────────────┼────────────────┼─────────────────────────────┤
│ drizzle-kit check   │ CI             │ Validates the migration     │
│                     │                │ folder                      │
└─────────────────────┴────────────────┴─────────────────────────────┘
```

A fresh "production" database, verified with Prisma:

```text
$ npx prisma migrate status
2 migrations found in prisma/migrations
Following migrations have not yet been applied:
20261129165158_init
20261129165213_add_checks

$ npx prisma migrate deploy
Applying migration `20261129165158_init`
Applying migration `20261129165213_add_checks`
All migrations have been successfully applied.

$ npx prisma migrate deploy
No pending migrations to apply.
```

`prisma migrate dev` needs a temporary **shadow database** (it creates and drops one to replay the history), so the
development role needs `CREATEDB`. Never point `migrate dev` at production.

### Rules

1. **Migrations are immutable once applied anywhere.** Editing one later is detected:
   `The migration 20261129165736_products_name_trgm was modified after it was applied.` (Prisma then wants to reset
   the development database.) Write a new migration instead.
2. **Deploy order:** apply migrations, then start the new code. Old code is still running during the deploy, so
   every migration must work with **both** versions (section 14.15).
3. **CI** applies all migrations to an empty database and runs the tests: a broken or order-dependent migration fails
   there, not in production.
4. **One database, one migration tool.** Two tools (or two services) migrating the same tables will drift apart.

---

## 14.14 Hand-written migrations

🟡 **Important**

Generators describe tables, columns, indexes and foreign keys. Many PostgreSQL features need SQL by hand:

```text
┌──────────────────┬─────────────────────────┬───────────────────────┐
│ Feature          │ Prisma                  │ Drizzle               │
╞══════════════════╪═════════════════════════╪═══════════════════════╡
│ CHECK            │ Hand-written            │ check()               │
│ constraints      │                         │                       │
├──────────────────┼─────────────────────────┼───────────────────────┤
│ Extensions       │ Hand-written            │ Custom migration      │
│ (pg_trgm,        │                         │                       │
│ citext...)       │                         │                       │
├──────────────────┼─────────────────────────┼───────────────────────┤
│ Triggers,        │ Hand-written            │ Custom migration      │
│ functions, views │                         │ (views: pgView)       │
├──────────────────┼─────────────────────────┼───────────────────────┤
│ Partial and      │ Hand-written; check     │ index().where(sql) /  │
│ expression       │ that the next migration │ expressions           │
│ indexes          │ does not drop them      │                       │
├──────────────────┼─────────────────────────┼───────────────────────┤
│ CREATE INDEX     │ Hand-written, works     │ Not possible inside   │
│ CONCURRENTLY     │                         │ its transaction       │
├──────────────────┼─────────────────────────┼───────────────────────┤
│ Data migrations  │ Hand-written            │ Custom migration      │
│ (backfills)      │                         │                       │
├──────────────────┼─────────────────────────┼───────────────────────┤
│ Row-level        │ Hand-written            │ pgPolicy()            │
│ security         │                         │                       │
│ policies         │                         │                       │
└──────────────────┴─────────────────────────┴───────────────────────┘
```

Create an empty migration and fill it:

```bash
npx prisma migrate dev --create-only --name products_name_trgm      # Prisma
npx drizzle-kit generate --custom --name products_name_trgm          # Drizzle
```

### ⚠️ Prisma drops indexes it does not know about

A trigram index (chapter 8) for `ILIKE '%...%'` search, in a hand-written Prisma migration:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX CONCURRENTLY products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
```

The next unrelated migration (adding a `reviews` table) was generated as:

```sql
-- DropIndex
DROP INDEX "products_name_trgm_idx";

-- CreateTable
CREATE TABLE "reviews" ( ...
```

Prisma ignores CHECK constraints, but it **manages indexes**: an index that exists in the migration history but not
in `schema.prisma` is "drift" to remove. Declare it in the schema, and the diff becomes empty again:

```prisma
  @@index([name(ops: raw("gin_trgm_ops"))], type: Gin, map: "products_name_trgm_idx")
```

Drizzle did not try to drop its hand-made index: it compares snapshots of `schema.ts`, and the custom migration
never entered a snapshot. The flip side: Drizzle does not know that index exists either.

### ⚠️ CONCURRENTLY and transactions

`CREATE INDEX CONCURRENTLY` builds an index without blocking writes (chapter 8), but cannot run inside a
transaction.

```text
# Drizzle: the migrator wraps all pending migrations in one transaction
Query: begin
Query: CREATE EXTENSION IF NOT EXISTS pg_trgm;
Query: CREATE INDEX CONCURRENTLY IF NOT EXISTS products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
Query: rollback
migration failed: CREATE INDEX CONCURRENTLY cannot run inside a transaction block
```

(`drizzle-kit migrate` failed the same way, with exit code 1 but **without printing the error**; the programmatic
migrator shows it.) The Prisma migration with the same two statements applied fine: Prisma runs the statements
without a transaction.

For large Drizzle tables, build the index with `CONCURRENTLY` in a separate step before the deploy (psql or a
script), and keep `CREATE INDEX IF NOT EXISTS ...` in the migration so fresh databases get it too.

---

## 14.15 Renames and destructive changes

🟡 **Important**

### What the tools generate for a rename

Renaming `fullName`/`full_name` to `displayName`/`display_name` in the schema:

```text
# Prisma (migrate dev)
⚠️ We found changes that cannot be executed:
  • Step 0 Added the required column `display_name` to the `customers` table without a default value.
    There are 10 rows in this table, it is not possible to execute this step.
⚠️  Warnings for the current datasource:
  • You are about to drop the column `full_name` on the `customers` table, which still contains 10 non-null values.
```

```sql
-- the SQL Prisma would run (prisma migrate diff --script)
ALTER TABLE "customers" DROP COLUMN "full_name",
ADD COLUMN     "display_name" TEXT NOT NULL;
```

```text
# Drizzle (drizzle-kit generate, interactive)
Is display_name column in customers table created or renamed from another column?
❯ + display_name             create column
  ~ full_name › display_name rename column
```

Choosing "rename column" generated `ALTER TABLE "customers" RENAME COLUMN "full_name" TO "display_name";`. The
**default** answer is "create column" (drop + add). In CI, without a terminal, drizzle-kit stops with
`Interactive prompts require a TTY terminal`.

For Prisma, write the rename yourself in a `--create-only` migration (`ALTER TABLE ... RENAME COLUMN`), or rename
only the field and keep the column: `displayName String @map("full_name")` generates no SQL at all.

### Zero-downtime changes: expand, then contract

Even a correct `RENAME COLUMN` breaks the **old** application version, which is still running during a rolling
deploy and still selects `full_name`. Split breaking changes across releases:

```mermaid
flowchart LR
    R1["Release 1 (expand)<br/>ADD COLUMN display_name<br/>backfill; app writes both"] --> R2["Release 2<br/>app reads display_name<br/>SET NOT NULL"] --> R3["Release 3 (contract)<br/>DROP COLUMN full_name"]
```

```sql
-- Release 1 (expand): add the new column, nullable, and backfill
ALTER TABLE customers ADD COLUMN display_name text;
UPDATE customers SET display_name = full_name WHERE display_name IS NULL;
-- (application now writes both columns, reads display_name)
-- Release 2: enforce
ALTER TABLE customers ALTER COLUMN display_name SET NOT NULL;
-- Release 3 (contract): nothing reads full_name any more
ALTER TABLE customers DROP COLUMN full_name;
```

```text
┌─────────────────────┬────────────────────┬─────────────────────────┐
│ Change              │ Safe in one step?  │ Safe approach           │
╞═════════════════════╪════════════════════╪═════════════════════════╡
│ Add nullable column │ Yes (fast since PG │ Direct                  │
│ / column with       │ 11)                │                         │
│ constant default    │                    │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Add NOT NULL column │ No: fails on       │ Add nullable, backfill, │
│ without default     │ existing rows      │ SET NOT NULL            │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Rename column or    │ No for running     │ Expand/contract, or a   │
│ table               │ code               │ view during transition  │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Drop column         │ Only after no code │ Remove from code first, │
│                     │ reads it           │ drop later              │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Change column type  │ Often rewrites the │ New column + backfill + │
│                     │ table and locks it │ swap                    │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Add index on a big  │ Blocks writes      │ CREATE INDEX            │
│ table               │                    │ CONCURRENTLY            │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Add foreign key /   │ Scans under lock   │ ADD ... NOT VALID, then │
│ CHECK on a big      │                    │ VALIDATE CONSTRAINT     │
│ table               │                    │                         │
├─────────────────────┼────────────────────┼─────────────────────────┤
│ Backfill millions   │ One huge           │ Batches of a few        │
│ of rows             │ transaction, bloat │ thousand rows           │
└─────────────────────┴────────────────────┴─────────────────────────┘
```

Set `lock_timeout` (for example `SET lock_timeout = '5s';` at the top of the migration) so a migration waiting for a
lock fails quickly instead of queueing all traffic behind it (chapter 9.16).

---

## 14.16 Failed migrations and drift

🟡 **Important**

### A failing Prisma migration leaves partial changes

```sql
-- migration 20261129170000_broken
CREATE TABLE should_not_exist (id int);
SELECT 1/0;
```

```text
$ npx prisma migrate deploy
Applying migration `20261129170000_broken`
Error: P3018
A migration failed to apply. New migrations cannot be applied before the error is recovered from.
Migration name: 20261129170000_broken
Database error code: 22012
Database error:
ERROR: division by zero

$ npx prisma migrate deploy
Error: P3009
migrate found failed migrations in the target database, new migrations will not be applied.
The `20261129170000_broken` migration started at 2026-11-29 16:58:03.727325 UTC failed
```

```text
to_regclass('should_not_exist')  ->  should_not_exist        (the table was left behind)
```

Because Prisma does not wrap a migration in a transaction, the first statement stayed. Recovery:

```bash
# 1. Undo the partial changes by hand (here: DROP TABLE should_not_exist)
# 2. Tell Prisma the migration is rolled back
npx prisma migrate resolve --rolled-back 20261129170000_broken
# 3. Fix the migration file, then deploy again
npx prisma migrate deploy
```

```text
Migration 20261129170000_broken marked as rolled back.
```

Prevention: wrap Prisma migrations in `BEGIN; ... COMMIT;` (as the example's `add_checks` does), except those with
`CONCURRENTLY`. With the wrapper, the same failure left nothing behind (`should_not_exist` did not exist).
(`migrate resolve --applied <name>` is the opposite: "this was applied by hand".)

Drizzle runs pending migrations in one transaction, and the chapter 13 runner one transaction per file: a failure
there leaves the database unchanged.

### Drift: somebody changed the database by hand

```sql
ALTER TABLE products ADD COLUMN hotfix_note text;     -- a "quick fix" in production
```

```text
$ npx prisma migrate dev
Drift detected: Your database schema is not in sync with your migration history.
[*] Changed the `products` table
  [+] Added column `hotfix_note`
We need to reset the "public" schema at "172.17.0.2:5432"
You may use prisma migrate reset to drop the development database.
All data will be lost.
```

In development, Prisma offers a reset; in production, `migrate deploy` does not check for drift, so the difference
stays invisible until it causes an error. Make every change through a migration, and compare schemas regularly:
`prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` printed
`-- This is an empty migration.` when everything matched.

---

## 14.17 Adopting an existing database

🔵 **Optional** · 🟡 **Important** when you add an ORM to a running system

### Introspection

`prisma db pull` on the chapter 13 database (`api_dev`):

```text
✔ Introspected 4 models and wrote them into prisma/schema.prisma in 133ms

*** WARNING ***
These constraints are not supported by Prisma Client, because Prisma currently does not fully support check
constraints. Read more: https://pris.ly/d/check-constraints
  - Model: "customers", constraint: "customers_email_check"
  - Model: "customers", constraint: "customers_full_name_check"
  - Model: "order_items", constraint: "order_items_quantity_check"
  - Model: "orders", constraint: "orders_status_check"
  - Model: "products", constraint: "products_name_check"
  - Model: "products", constraint: "products_price_non_negative"
  - Model: "products", constraint: "products_stock_non_negative"
```

```prisma
model products {
  id          BigInt        @id @default(autoincrement())
  sku         String        @unique
  name        String
  price       Decimal       @db.Decimal(10, 2)
  stock       Int           @default(0)
  tags        String[]      @default([])
  created_at  DateTime      @default(now()) @db.Timestamptz(6)
  updated_at  DateTime      @default(now()) @db.Timestamptz(6)
  order_items order_items[]

  @@index([created_at(sort: Desc), id(sort: Desc)])
}
```

Model and field names follow the tables (`products`, `created_at`): rename them to `Product`/`createdAt` with
`@@map`/`@map`. The `updated_at` **trigger** is not mentioned at all.

`drizzle-kit pull` kept the CHECK constraints and identity columns, but its output needs review. Generating a
migration from the pulled `schema.ts` into an empty database produced:

```text
"tags" text[] DEFAULT '{""}' NOT NULL                                   (was '{}': an array with one empty string)
products_created_at_id_idx ... USING btree ("created_at" int8_ops,"id" int8_ops)   (DESC lost; int8_ops on a timestamptz)
ERROR:  value "9223372036854776000" is out of range for type bigint     (identity MAXVALUE rounded by JavaScript)
```

Treat introspected schemas as a **draft** to correct, never as truth.

### Baselining

The database already has its tables, so the first migration must be recorded as applied without running it:

```bash
mkdir -p prisma/migrations/0_init
npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script -o prisma/migrations/0_init/migration.sql
npx prisma migrate resolve --applied 0_init
npx prisma migrate status          # Database schema is up to date!
```

The data stayed untouched (5 products). But the generated `0_init` SQL contained **no** CHECK constraint and no
trigger, so a fresh database built from the migrations would differ from production. Prefer the real DDL as the
baseline: `pg_dump --schema-only` (chapter 16), cleaned up, saved as `0_init/migration.sql`.

---

## 14.18 Seed data

🟡 **Important**

```ts
// Prisma: prisma/seed.ts (configured as migrations.seed in prisma.config.ts; run with `npx prisma db seed`)
for (const p of products) {
  await prisma.product.upsert({ where: { sku: p.sku }, create: p, update: { name: p.name, price: p.price } });
}
```

```ts
// Drizzle: src/seed.ts, one INSERT ... ON CONFLICT for all rows
await db.insert(products).values([
  { sku: 'KB-001', name: 'Mechanical Keyboard', price: '89.99', stock: 25, tags: ['keyboards', 'bestseller'] },
  // ...
]).onConflictDoUpdate({ target: products.sku, set: { name: sql`excluded.name`, price: sql`excluded.price` } });
```

```text
$ npx prisma db seed            (run twice)
Running seed command `tsx prisma/seed.ts` ...
seeded 2 customers, 5 products
seeded 2 customers, 5 products
```

```text
┌─────────────────────────┬──────────────────────┬───────────────────┐
│ Kind of data            │ Where                │ Rule              │
╞═════════════════════════╪══════════════════════╪═══════════════════╡
│ Reference data the app  │ Migration            │ Idempotent: ON    │
│ needs (roles,           │                      │ CONFLICT DO       │
│ countries, statuses)    │                      │ NOTHING           │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Development and demo    │ Seed script          │ Idempotent        │
│ data                    │                      │ upserts by        │
│                         │                      │ natural key       │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Test data               │ Created by each test │ Unique values     │
│                         │                      │ (sku: 'T-' +      │
│                         │                      │ Date.now())       │
├─────────────────────────┼──────────────────────┼───────────────────┤
│ Large realistic data    │ generate_series      │ Never in          │
│ sets                    │ scripts (chapter 12) │ production        │
└─────────────────────────┴──────────────────────┴───────────────────┘
```

- Upsert by a **natural key** (`sku`, `email`), never by generated ids.
- Update only fields that the seed owns: `stock` is left alone, so rerunning the seed does not reset inventory.
- In Prisma 7, `migrate reset` and `migrate dev` do **not** seed automatically: after `prisma migrate reset --force`
  the products table was empty until `prisma db seed` ran.

---

## 14.19 ORMs in production

🟡 **Important**

```text
┌──────────────────┬─────────────────────────────────────────────────┐
│ Area             │ Practice                                        │
╞══════════════════╪═════════════════════════════════════════════════╡
│ Clients          │ One PrismaClient / one drizzle(pool) per        │
│                  │ process; never per request                      │
├──────────────────┼─────────────────────────────────────────────────┤
│ Pool size        │ adapter max / pg.Pool max x instances below     │
│                  │ max_connections (chapter 12.14)                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ Serverless       │ A pooler (PgBouncer, RDS Proxy, Neon/Supabase   │
│                  │ poolers) in front of PostgreSQL                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ Build            │ prisma generate in CI; commit generated SQL     │
│                  │ migrations, not the generated client            │
├──────────────────┼─────────────────────────────────────────────────┤
│ Deploy           │ Run migrate deploy / migrate.ts as a separate   │
│                  │ step before the new version starts              │
├──────────────────┼─────────────────────────────────────────────────┤
│ Timeouts         │ statement_timeout and lock_timeout on the       │
│                  │ application and migration roles                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ Logging          │ Query logs in development; slow-query logs and  │
│                  │ pg_stat_statements in production                │
├──────────────────┼─────────────────────────────────────────────────┤
│ Errors           │ Map P-codes / cause.code to HTTP in one place;  │
│                  │ never return detail                             │
├──────────────────┼─────────────────────────────────────────────────┤
│ Reports and bulk │ Raw SQL (typed with $queryRaw / sql<T>) or COPY │
│ work             │ (chapter 13.15)                                 │
├──────────────────┼─────────────────────────────────────────────────┤
│ Upgrades         │ Pin exact versions; read the generated SQL      │
│                  │ after every ORM upgrade                         │
└──────────────────┴─────────────────────────────────────────────────┘
```

---

## Common mistakes

```text
┌──────────────────────┬─────────────────┬───────────────────────────┐
│ Mistake              │ Consequence     │ Fix                       │
╞══════════════════════╪═════════════════╪═══════════════════════════╡
│ Applying generated   │ Data loss       │ Review every migration in │
│ migrations without   │ (rename as DROP │ the pull request          │
│ reading them         │ + ADD), locks,  │                           │
│                      │ missing         │                           │
│                      │ constraints     │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Read-then-write      │ Lost update:    │ Atomic UPDATE ... WHERE,  │
│ inside a transaction │ 5-6 sales of 2  │ FOR UPDATE, or            │
│                      │ units           │ serializable + retry      │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Calling the ORM in a │ N+1: 11 queries │ include / with / joins;   │
│ loop                 │ instead of 1    │ count queries in dev      │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ $queryRawUnsafe /    │ SQL injection:  │ Tagged templates;         │
│ sql.raw with input   │ all 5 rows      │ parameters                │
│                      │ returned        │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ res.json() of Prisma │ TypeError: Do   │ Map to number / string in │
│ rows with BigInt     │ not know how to │ responses                 │
│                      │ serialize a     │                           │
│                      │ BigInt          │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Relying on Decimal / │ "24.5" instead  │ toFixed(2) or format in   │
│ JSON formatting      │ of "24.50"      │ SQL                       │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ DateTime without     │ timestamp       │ Always @db.Timestamptz    │
│ @db.Timestamptz      │ without time    │                           │
│                      │ zone            │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Hand-made index      │ The next        │ Declare it with           │
│ missing from         │ migration drops │ @@index(..., map)         │
│ schema.prisma        │ it              │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ drizzle .desc()      │ Index unusable: │ .desc().nullsFirst()      │
│ index with ORDER BY  │ seq scan + sort │                           │
│ ... DESC             │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ CONCURRENTLY in a    │ Migration fails │ Separate step; IF NOT     │
│ Drizzle migration    │ (transaction    │ EXISTS in the migration   │
│                      │ block)          │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Multi-statement      │ Partial changes │ Wrap in BEGIN/COMMIT;     │
│ Prisma migration     │ on failure,     │ migrate resolve after     │
│ without BEGIN/COMMIT │ P3009 blocks    │ fixing                    │
│                      │ deploys         │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Editing an applied   │ Checksum        │ New migration             │
│ migration            │ mismatch,       │                           │
│                      │ environments    │                           │
│                      │ diverge         │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Hotfix by hand in    │ Drift; next     │ Every change through a    │
│ production           │ migration fails │ migration                 │
│                      │ or undoes it    │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ migrate dev / push / │ Reset prompts,  │ migrate deploy only       │
│ reset against        │ data loss       │                           │
│ production           │                 │                           │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ Trusting             │ Wrong defaults, │ Review; baseline with     │
│ introspection output │ broken indexes  │ pg_dump                   │
├──────────────────────┼─────────────────┼───────────────────────────┤
│ env() in             │ prisma generate │ process.env.DATABASE_URL  │
│ prisma.config.ts     │ fails in CI     │                           │
│                      │ without         │                           │
│                      │ DATABASE_URL    │                           │
└──────────────────────┴─────────────────┴───────────────────────────┘
```

---

## Best practices

1. **Read the SQL**: every generated migration, and the query log of every new feature in development.
2. **Keep the database the source of truth for integrity**: CHECK, NOT NULL, foreign keys, unique constraints, even
   if the ORM cannot express them (hand-written migrations).
3. **Declare everything the generator manages** (Prisma indexes) so it does not undo your SQL.
4. **Make migrations atomic** where possible (`BEGIN/COMMIT` in Prisma), and set `lock_timeout`.
5. **Expand, then contract** for renames, type changes and drops; never break the running version.
6. **Migrations are immutable**, applied by `deploy` commands in the pipeline, tested on an empty database in CI.
7. **Use atomic updates** for counters and stock; transactions alone do not prevent lost updates.
8. **Load relations with include / with**, never in loops.
9. **Raw SQL only through tagged templates**; it is the right tool for reports.
10. **Map types at the API boundary**: BigInt, Decimal, dates.
11. **Seed idempotently** by natural keys; reference data in migrations.
12. **Pin ORM versions** and re-read generated SQL after upgrades.

---

## Key takeaways

- An ORM generates SQL and types; you still own correctness, performance and safe migrations.
- Prisma 7: `prisma.config.ts` + `schema.prisma`, a driver adapter on `pg`, an explicit `prisma generate`, no
  automatic seeding. Drizzle: TypeScript schema, no codegen, SQL-like queries on a normal `pg.Pool`.
- Prisma's first migration had nullable `tags`, no CHECKs and an application-only `updated_at`; Drizzle's had
  identity columns and CHECKs, but `DESC NULLS LAST` indexes that `ORDER BY ... DESC` cannot use (8.6 ms vs
  0.045 ms).
- Prisma ignores CHECK constraints but **drops unknown indexes** in the next migration.
- Prisma runs migrations without a transaction (partial changes, P3009, `migrate resolve`); Drizzle runs them in one
  (atomic, but no `CONCURRENTLY`).
- Renames: Prisma generates DROP + ADD, Drizzle asks (default: drop + add). Use expand/contract in production.
- A read-then-write transaction oversold 5-6 of 2 units; an atomic conditional update sold exactly 2.
- N+1 loop: 11 queries; `include`: 1 (join) or 3 (query strategy).
- Prisma: BigInt breaks `JSON.stringify`, Decimal prints `"24.5"`; Drizzle: numeric strings, but `"24.5"` from the
  relational API.
- Errors: Prisma P-codes with the SQLSTATE in `meta`; Drizzle `DrizzleQueryError` with the pg error in `cause`.
- `$queryRawUnsafe` and `sql.raw` are as injectable as string concatenation.
- Introspection (`db pull`, `drizzle-kit pull`) gives a draft; baselines should come from the real DDL.

---

## Practical exercise

Use **one** of the example projects (or both).

1. **Add product reviews.** A customer can review a product once (`rating` 1-5, optional `body`, `created_at`).
   Deleting a product deletes its reviews. Model it, generate the migration, and make sure the database rejects
   a rating of 6. Read the generated SQL before applying it: is anything unexpected in it?
2. **Upsert reviews.** Write `review(sku, email, rating, body?)` so that a second review by the same customer
   updates the first instead of failing or duplicating.
3. **Report.** Return each product's average rating and number of reviews in one query.
4. **Rename safely.** Your team wants to rename `products.name` to `products.title` in production with zero
   downtime. Write the sequence of migrations and application changes.
5. **Spot the bug.** Why can this code sell more than the available stock, and how do you fix it in Prisma and in
   Drizzle?

   ```ts
   await prisma.$transaction(async (tx) => {
     const p = await tx.product.findUniqueOrThrow({ where: { id } });
     if (p.stock < qty) throw new Error('out of stock');
     await tx.product.update({ where: { id }, data: { stock: p.stock - qty } });
   });
   ```

<details>
<summary><strong>Show solutions</strong></summary>

**1. Prisma.** Model (plus `reviews Review[]` on `Customer` and `Product`):

```prisma
model Review {
  id         BigInt   @id @default(autoincrement())
  productId  BigInt   @map("product_id")
  customerId BigInt   @map("customer_id")
  rating     Int      @db.SmallInt
  body       String?
  createdAt  DateTime @default(now()) @map("created_at") @db.Timestamptz
  product    Product  @relation(fields: [productId], references: [id], onDelete: Cascade)
  customer   Customer @relation(fields: [customerId], references: [id])

  @@unique([productId, customerId])
  @@index([customerId])
  @@map("reviews")
}
```

`npx prisma migrate dev --create-only --name add_reviews`, then append the CHECK by hand:

```sql
-- Added by hand: Prisma cannot express CHECK constraints.
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range" CHECK (rating BETWEEN 1 AND 5);
```

The unexpected part: if `products_name_trgm_idx` is not declared in `schema.prisma`, the generated file starts with
`DROP INDEX "products_name_trgm_idx";` (section 14.14). With the index declared, it contains only the new table,
its indexes and foreign keys.

**1. Drizzle.**

```ts
export const reviews = pgTable('reviews', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  productId: bigint('product_id', { mode: 'number' }).notNull().references(() => products.id, { onDelete: 'cascade' }),
  customerId: bigint('customer_id', { mode: 'number' }).notNull().references(() => customers.id),
  rating: smallint('rating').notNull(),
  body: text('body'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('reviews_product_id_customer_id_key').on(t.productId, t.customerId),
  index('reviews_customer_id_idx').on(t.customerId),
  check('reviews_rating_range', sql`${t.rating} BETWEEN 1 AND 5`),
]);
```

```sql
-- drizzle/0003_add_reviews.sql (generated, excerpt)
CREATE TABLE "reviews" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (...),
	"product_id" bigint NOT NULL,
	"customer_id" bigint NOT NULL,
	"rating" smallint NOT NULL,
	"body" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_rating_range" CHECK ("reviews"."rating" BETWEEN 1 AND 5)
);
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
CREATE UNIQUE INDEX "reviews_product_id_customer_id_key" ON "reviews" USING btree ("product_id","customer_id");
```

**2 and 3. Prisma.**

```ts
async function review(sku: string, email: string, rating: number, body?: string) {
  const [product, customer] = await Promise.all([
    prisma.product.findUniqueOrThrow({ where: { sku }, select: { id: true } }),
    prisma.customer.findUniqueOrThrow({ where: { email }, select: { id: true } }),
  ]);
  return prisma.review.upsert({
    where: { productId_customerId: { productId: product.id, customerId: customer.id } },
    create: { productId: product.id, customerId: customer.id, rating, body },
    update: { rating, body },
  });
}

await review('KB-001', 'asha@example.com', 5, 'Great keys');
await review('KB-001', 'ben@example.com', 3);
await review('KB-001', 'ben@example.com', 4, 'Grew on me');      // updates, does not duplicate
await review('MS-002', 'asha@example.com', 4);
await review('MS-002', 'ben@example.com', 6);                    // rejected by the CHECK

const stats = await prisma.review.groupBy({
  by: ['productId'],
  _avg: { rating: true },
  _count: { _all: true },
  orderBy: { productId: 'asc' },
});
```

```text
rating 6 -> P2039 23514
[
  { productId: 1, avg: 4.5, reviews: 2 },
  { productId: 2, avg: 4, reviews: 1 }
]
```

**2 and 3. Drizzle.** One statement per review (ids looked up in subqueries), and a `LEFT JOIN` so products without
reviews appear too:

```ts
async function review(sku: string, email: string, rating: number, body?: string) {
  await db.insert(reviews).values({
    productId: sql`(SELECT id FROM products WHERE sku = ${sku})`,
    customerId: sql`(SELECT id FROM customers WHERE email = ${email})`,
    rating, body,
  }).onConflictDoUpdate({
    target: [reviews.productId, reviews.customerId],
    set: { rating: sql`excluded.rating`, body: sql`excluded.body` },
  });
}

const rows = await db.select({
  sku: products.sku,
  avgRating: sql<string | null>`round(${avg(reviews.rating)}, 2)`,
  reviews: count(reviews.id),
}).from(products).leftJoin(reviews, eq(reviews.productId, products.id))
  .groupBy(products.id).orderBy(products.id).limit(3);
```

```text
rating 6 -> 23514 reviews_rating_range
[
  { sku: 'KB-001', avgRating: '4.50', reviews: 2 },
  { sku: 'MS-002', avgRating: '4.00', reviews: 1 },
  { sku: 'MN-003', avgRating: null, reviews: 0 }
]
```

Both versions were run twice: the second run gives the same numbers (upserts, no duplicates).

**4.** Expand/contract over three releases (section 14.15):

1. Migration: `ALTER TABLE products ADD COLUMN title text;` and a batched backfill
   `UPDATE products SET title = name WHERE title IS NULL` (in batches on a large table). Application writes **both**
   columns, still reads `name`.
2. Application reads `title`. Migration: `ALTER TABLE products ALTER COLUMN title SET NOT NULL;` and recreate the
   trigram index on `title` with `CONCURRENTLY`.
3. After no running version uses `name`: migration `ALTER TABLE products DROP COLUMN name;`.

Never let the generator produce this as one migration: Prisma would emit `DROP COLUMN name, ADD COLUMN title`
(data loss), and even a correct `RENAME COLUMN` would break the version still running during the deploy.

**5.** Two concurrent transactions both read the same `stock`, both pass the check, and both write
`stock = p.stock - qty`, computed from the **old** value: a lost update (section 14.7 measured 5-6 sales from a
stock of 2). Fix by checking and writing in one statement:

```ts
// Prisma
const { count } = await tx.product.updateMany({
  where: { id, stock: { gte: qty } },
  data: { stock: { decrement: qty } },
});
if (count === 0) throw new Error('out of stock');

// Drizzle
const updated = await tx.update(products)
  .set({ stock: sql`${products.stock} - ${qty}` })
  .where(and(eq(products.id, id), gte(products.stock, qty)))
  .returning({ id: products.id });
if (updated.length === 0) tx.rollback();
```

Alternatives: lock the row first (`SELECT ... FOR UPDATE` via raw SQL), or run the transaction as
`Serializable` and retry on `40001`. Keep `CHECK (stock >= 0)` as the safety net.

</details>

---

## Related files

- Previous: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Next: [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)
- Example projects: [examples/14-prisma/](examples/14-prisma/), [examples/14-drizzle/](examples/14-drizzle/)
- Timestamps and time zones: [03-Data-Types.md](03-Data-Types.md)
- Index ordering, trigram and concurrent indexes: [08-Indexes.md](08-Indexes.md)
- Lost updates, DDL locks, identity columns: [09-Transactions.md § 9.14](09-Transactions.md#914-the-lost-update-problem-five-solutions), [§ 9.16](09-Transactions.md#916-table-level-locks-and-the-ddl-lock-queue), [§ 9.20](09-Transactions.md#920-sequences-and-identity-columns-in-depth)
- Triggers for `updated_at`: [11-Functions-and-Triggers.md](11-Functions-and-Triggers.md)
- N+1 measured: [12-Query-Optimization.md § 12.12](12-Query-Optimization.md#1212-the-n1-query-problem-measured)
- pg pools, transactions and error mapping: [13-PostgreSQL-with-Node.js.md § 13.12](13-PostgreSQL-with-Node.js.md#1312-transactions-placing-an-order), [§ 13.13](13-PostgreSQL-with-Node.js.md#1313-turning-database-errors-into-http-responses), [§ 13.17](13-PostgreSQL-with-Node.js.md#1317-migrations-and-seed-data)
- `pg_dump --schema-only` and backups: [16-Backup-Security-and-Monitoring.md](16-Backup-Security-and-Monitoring.md)

**Sources**

- Prisma ORM documentation — <https://www.prisma.io/docs/orm>
- Prisma config reference (prisma.config.ts) — <https://www.prisma.io/docs/orm/reference/prisma-config-reference>
- Prisma Migrate: development and production, shadow database, baselining, resolving failures — <https://www.prisma.io/docs/orm/prisma-migrate>
- Prisma error reference (P-codes) — <https://www.prisma.io/docs/orm/reference/error-reference>
- Prisma relation load strategies — <https://www.prisma.io/docs/orm/prisma-client/queries/relation-queries>
- Prisma transactions — <https://www.prisma.io/docs/orm/prisma-client/queries/transactions>
- Drizzle ORM documentation — <https://orm.drizzle.team/docs/overview>
- Drizzle Kit (generate, migrate, pull, check) — <https://orm.drizzle.team/docs/kit-overview>
- Drizzle relational queries — <https://orm.drizzle.team/docs/rqb>
- PostgreSQL ALTER TABLE (NOT VALID, VALIDATE CONSTRAINT, lock levels) — <https://www.postgresql.org/docs/17/sql-altertable.html>
- PostgreSQL CREATE INDEX (CONCURRENTLY, NULLS FIRST/LAST) — <https://www.postgresql.org/docs/17/sql-createindex.html>
- PostgreSQL indexes and ORDER BY — <https://www.postgresql.org/docs/17/indexes-ordering.html>
