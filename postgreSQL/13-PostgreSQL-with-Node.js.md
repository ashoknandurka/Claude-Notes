# Chapter 13 — PostgreSQL with Node.js

> **Goal of this chapter:** build a production-quality REST API with Express 5, TypeScript and the
> `pg` driver (node-postgres). You will connect correctly (one pool per process), understand how
> PostgreSQL types arrive in JavaScript, write only parameterized SQL, run multi-statement work in
> transactions, turn database errors into clean HTTP responses, paginate, stream large exports, run
> migrations, test against a real database and shut down gracefully. Every snippet comes from a
> complete project that you can run: [examples/13-express-pg/](examples/13-express-pg/), with 9 passing
> integration tests. Two real bugs found while building it are explained in sections 13.9 and 13.13.
>
> **Prerequisites:** [05-Constraints-and-Relationships.md](05-Constraints-and-Relationships.md) (named
> constraints), [09-Transactions.md](09-Transactions.md) (§ 9.21 the transaction helper),
> [12-Query-Optimization.md](12-Query-Optimization.md) (§ 12.12 N+1, § 12.14 pooling).
> **Next:** [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)

---

## Table of contents

- [13.1 Setup: the example project](#131-setup-the-example-project)
- [13.2 How Node.js talks to PostgreSQL](#132-how-nodejs-talks-to-postgresql)
- [13.3 Connecting with a Client](#133-connecting-with-a-client)
- [13.4 Pool vs Client](#134-pool-vs-client)
- [13.5 Configuring the pool](#135-configuring-the-pool)
- [13.6 Query results and type conversion](#136-query-results-and-type-conversion)
- [13.7 Parameterized queries and SQL injection](#137-parameterized-queries-and-sql-injection)
- [13.8 Project structure](#138-project-structure)
- [13.9 Configuration and request validation](#139-configuration-and-request-validation)
- [13.10 A CRUD repository](#1310-a-crud-repository)
- [13.11 Pagination, sorting and search](#1311-pagination-sorting-and-search)
- [13.12 Transactions: placing an order](#1312-transactions-placing-an-order)
- [13.13 Turning database errors into HTTP responses](#1313-turning-database-errors-into-http-responses)
- [13.14 Wiring it into Express 5](#1314-wiring-it-into-express-5)
- [13.15 Streaming large results with COPY](#1315-streaming-large-results-with-copy)
- [13.16 LISTEN / NOTIFY from Node.js](#1316-listen--notify-from-nodejs)
- [13.17 Migrations and seed data](#1317-migrations-and-seed-data)
- [13.18 Raw SQL, query builders and ORMs](#1318-raw-sql-query-builders-and-orms)
- [13.19 Testing against a real database](#1319-testing-against-a-real-database)
- [13.20 Graceful shutdown and production checklist](#1320-graceful-shutdown-and-production-checklist)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 13.1 Setup: the example project

🟢 **Essential**

The chapter follows one small shop API. Its schema and seed data are in
[sql/13-api-schema.sql](sql/13-api-schema.sql) (database `api_dev`), and the code is in
[examples/13-express-pg/](examples/13-express-pg/).

```bash
# PostgreSQL: the pg-learn container from 00-README.md section 6
docker exec -i pg-learn psql -U dev -d learn < sql/13-api-schema.sql   # drops + recreates api_dev

cd examples/13-express-pg
npm install
export DATABASE_URL=postgresql://dev:devpassword@localhost:5432/api_dev
npm run dev          # tsx watch src/server.ts -> http://localhost:3000
npm test             # 9 integration tests (reload the schema first)
```

```text
┌─────────────────────────┬─────────────┬────────────────────────────┐
│ Package                 │ Version     │ Role                       │
╞═════════════════════════╪═════════════╪════════════════════════════╡
│ pg                      │ 8.23.1      │ The PostgreSQL driver      │
│                         │             │ (node-postgres)            │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ express                 │ 5.3.0       │ HTTP framework; v5         │
│                         │             │ forwards async errors      │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ zod                     │ 4.6.7       │ Validates environment      │
│                         │             │ variables and request      │
│                         │             │ bodies                     │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ pg-copy-streams         │ 7.0.0       │ COPY ... TO STDOUT as a    │
│                         │             │ Node.js stream             │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ typescript, tsx         │ 7.0.2,      │ Type checking; run .ts     │
│                         │ 4.23.15     │ files directly             │
├─────────────────────────┼─────────────┼────────────────────────────┤
│ @types/pg,              │ 8.23.1,     │ Type definitions           │
│ @types/express,         │ 5.0.6,      │                            │
│ @types/node             │ 26.6.11     │                            │
└─────────────────────────┴─────────────┴────────────────────────────┘
```

The schema (simplified view):

```mermaid
erDiagram
    customers ||--o{ orders : places
    orders ||--|{ order_items : contains
    products ||--o{ order_items : "sold as"
    customers {
        bigint id PK
        text email UK
        text full_name
    }
    products {
        bigint id PK
        text sku UK
        numeric price
        int stock
        text_array tags
    }
    orders {
        bigint id PK
        bigint customer_id FK
        text status
        timestamptz placed_at
    }
    order_items {
        bigint order_id PK
        bigint product_id PK
        int quantity
        numeric unit_price
    }
```

Seed data: customers Asha Rao (1) and Ben Carter (2); products KB-001 keyboard 89.99 (stock 25), MS-002 mouse
24.50 (120), MN-003 monitor 279.00 (**2**), DK-004 desk 449.00 (5), CB-005 cable 9.99 (500). The constraints have
explicit names (`products_sku_key`, `products_stock_non_negative`, `orders_customer_fkey`, ...) because the API maps
them to error messages (section 13.13).

---

## 13.2 How Node.js talks to PostgreSQL

🟢 **Essential**

A driver opens a **TCP connection** to the server, authenticates, and then exchanges messages using the PostgreSQL
**wire protocol**. Each connection is served by its own server **process** (chapter 1.5), and one connection runs
**one statement at a time**.

```mermaid
sequenceDiagram
    participant R as Express route
    participant P as pg.Pool
    participant C as Connection (socket)
    participant S as PostgreSQL backend process
    R->>P: pool.query(sql, params)
    P->>C: take an idle connection (or open one)
    C->>S: Parse + Bind(params) + Execute
    S-->>C: RowDescription, DataRow..., CommandComplete
    C-->>P: rows parsed to JS values
    P-->>R: { rows, rowCount, fields }
    P->>P: connection returned to the idle list
```

The protocol has two ways to send a query, and the difference matters for security (section 13.7):

```text
┌───────────────────────┬──────────────────┬─────────────────────────┐
│                       │ Simple query     │ Extended query protocol │
│                       │ protocol         │                         │
╞═══════════════════════╪══════════════════╪═════════════════════════╡
│ Used by pg when       │ No parameters    │ You pass values ($1,    │
│                       │                  │ $2, ...)                │
├───────────────────────┼──────────────────┼─────────────────────────┤
│ SQL and values        │ One string       │ SQL text sent           │
│                       │                  │ separately from values  │
├───────────────────────┼──────────────────┼─────────────────────────┤
│ Several statements in │ Allowed (a; b;   │ Refused (42601)         │
│ one call              │ c)               │                         │
├───────────────────────┼──────────────────┼─────────────────────────┤
│ Prepared statements   │ No               │ Yes (named or unnamed)  │
└───────────────────────┴──────────────────┴─────────────────────────┘
```

### Drivers you will meet

```text
┌───────────────────────┬───────────────┬────────────────────────────┐
│ Library               │ What it is    │ Notes                      │
╞═══════════════════════╪═══════════════╪════════════════════════════╡
│ pg (node-postgres)    │ The standard  │ Used by most ORMs and      │
│                       │ driver        │ query builders underneath; │
│                       │               │ this chapter               │
├───────────────────────┼───────────────┼────────────────────────────┤
│ postgres              │ Alternative   │ Tagged-template API        │
│ (postgres.js)         │ driver        │ sql`...${v}`; fast         │
├───────────────────────┼───────────────┼────────────────────────────┤
│ Kysely, Knex          │ Query         │ Build SQL from JS calls;   │
│                       │ builders      │ pg underneath              │
├───────────────────────┼───────────────┼────────────────────────────┤
│ Prisma, Drizzle,      │ ORMs          │ Schema in code,            │
│ TypeORM, Sequelize    │               │ migrations, typed results  │
│                       │               │ (chapter 14)               │
└───────────────────────┴───────────────┴────────────────────────────┘
```

Learning `pg` first pays off even if you use an ORM: connection pools, transactions, error codes and type
conversion work the same way underneath.

### 🍃 MongoDB comparison

```text
┌───────────────────┬──────────────────────────┬─────────────────────┐
│ Topic             │ MongoDB driver /         │ pg                  │
│                   │ Mongoose                 │                     │
╞═══════════════════╪══════════════════════════╪═════════════════════╡
│ Connection        │ MongoClient keeps an     │ You create a        │
│                   │ internal pool            │ pg.Pool explicitly  │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Queries           │ Objects: find({ email }) │ SQL text +          │
│                   │                          │ parameters: $1      │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Injection risk    │ Operator injection ({    │ String              │
│                   │ "$gt": "" })             │ concatenation into  │
│                   │                          │ SQL                 │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Results           │ BSON documents           │ Rows; types         │
│                   │                          │ converted by        │
│                   │                          │ parsers             │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ ObjectId /        │ ObjectId, Long,          │ bigint arrives as   │
│ numbers           │ Decimal128               │ string, numeric as  │
│                   │                          │ string              │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Multi-document    │ session.withTransaction( │ BEGIN ... COMMIT on │
│ atomicity         │ )                        │ one client          │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Schema            │ Mongoose schema in app   │ Tables +            │
│                   │                          │ constraints in the  │
│                   │                          │ database            │
└───────────────────┴──────────────────────────┴─────────────────────┘
```

---

## 13.3 Connecting with a Client

🟢 **Essential**

`pg.Client` is **one connection**. It is the right tool for scripts, migrations and `LISTEN`; a web server uses a
pool (section 13.4).

```ts
import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const res = await client.query('SELECT id, sku, price FROM products WHERE id = $1', [1]);
console.log(res.rows, res.rowCount, res.command, res.fields.map((f) => f.name));
await client.end();
```

```text
[ { id: '1', sku: 'KB-001', price: '89.99' } ] 1 SELECT [ 'id', 'sku', 'price' ]
```

Notice `id: '1'` and `price: '89.99'`: **strings**. Section 13.6 explains why and what to do.

### The result object

```text
┌──────────┬─────────────────────────────────────────────────────────┐
│ Property │ Meaning                                                 │
╞══════════╪═════════════════════════════════════════════════════════╡
│ rows     │ Array of row objects (or arrays with rowMode: 'array')  │
├──────────┼─────────────────────────────────────────────────────────┤
│ rowCount │ Rows returned or affected (UPDATE/DELETE: how many      │
│          │ changed)                                                │
├──────────┼─────────────────────────────────────────────────────────┤
│ command  │ SELECT, INSERT, UPDATE, DELETE, ...                     │
├──────────┼─────────────────────────────────────────────────────────┤
│ fields   │ Column names and type OIDs (dataTypeID)                 │
└──────────┴─────────────────────────────────────────────────────────┘
```

### Connection strings

```text
postgresql://USER:PASSWORD@HOST:PORT/DATABASE?sslmode=require
postgresql://dev:devpassword@localhost:5432/api_dev
```

- Special characters in the password must be **URL-encoded** (`p@ss` becomes `p%40ss`).
- Without `connectionString`, `pg` reads the standard libpq variables `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`,
  `PGDATABASE`.
- Keep credentials in environment variables or a secret manager, never in the repository. The example ships a
  `.env.example` and ignores `.env`.

### TLS (SSL)

Managed databases (RDS, Cloud SQL, Azure, Supabase, Neon) require TLS. Verify the server certificate instead of
turning verification off:

```ts
import { readFileSync } from 'node:fs';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { ca: readFileSync('/etc/ssl/certs/rds-global-bundle.pem', 'utf8') },  // provider's CA bundle
});
```

⚠️ `ssl: { rejectUnauthorized: false }` encrypts the traffic but accepts **any** certificate, so a
man-in-the-middle is not detected. Use it only for local experiments.

---

## 13.4 Pool vs Client

🟢 **Essential**

Opening a connection costs a TCP handshake, authentication and a new server process: chapter 12.14 measured
**15 ms per new connection vs 0.2 ms per pooled query**. A **pool** keeps a few connections open and lends them
out.

```mermaid
flowchart LR
    subgraph Node.js process
      R1[request 1] --> P
      R2[request 2] --> P
      R3[request 3] --> P
      P[pg.Pool<br/>max = 10]
    end
    P --- C1[(conn 1)]
    P --- C2[(conn 2)]
    P -. opens more up to max .- C3[(conn 3)]
    C1 & C2 & C3 --> DB[(PostgreSQL)]
```

```text
┌─────────────────────────┬──────────────────────────────────────────┐
│ Use                     │ When                                     │
╞═════════════════════════╪══════════════════════════════════════════╡
│ pool.query(sql, params) │ One statement. The pool checks out a     │
│                         │ connection, runs it, releases it         │
├─────────────────────────┼──────────────────────────────────────────┤
│ pool.connect() +        │ Several statements on the SAME           │
│ client.release()        │ connection: transactions, session        │
│                         │ settings, COPY                           │
├─────────────────────────┼──────────────────────────────────────────┤
│ new pg.Client()         │ Scripts, migrations, LISTEN; not per     │
│                         │ HTTP request                             │
└─────────────────────────┴──────────────────────────────────────────┘
```

### Rule 1: create the pool once

Create the pool in one module (`src/db.ts`) and import it everywhere. Node caches modules, so every import shares
the same pool. A `new Pool()` inside a route handler opens new connections on every request and never closes
them.

### Rule 2: always release checked-out clients

A client taken with `pool.connect()` stays checked out until you call `release()`. Forget it once per request, and
the pool runs dry. Verified with a pool of 2 and `connectionTimeoutMillis: 500`:

```ts
const small = new pg.Pool({ connectionString: url, max: 2, connectionTimeoutMillis: 500 });
const a = await small.connect();
const b = await small.connect();          // both never released
await small.query('SELECT 1');            // waits for a free connection...
```

```text
timeout exceeded when trying to connect after 500 ms { total: 2, idle: 0, waiting: 0 }
```

Without `connectionTimeoutMillis` (default: wait forever) the request would **hang** instead. Always release in
`finally`:

```ts
const client = await pool.connect();
try {
  // ... several queries on client ...
} finally {
  client.release();          // runs on success AND on error
}
```

### 🍃 MongoDB comparison

`MongoClient` also pools connections internally (`maxPoolSize`, default 100), and you also create it once per
process. The difference is that MongoDB never makes you "check out" a connection: sessions handle that. With `pg`
you check out explicitly for transactions, so you must also give the connection back.

---

## 13.5 Configuring the pool

🟢 **Essential**

`src/db.ts` from the example:

```ts
import pg from 'pg';
import { config } from './config.js';

const { Pool, types } = pg;

// bigint (int8) columns and count(*) arrive as strings by default. Our ids stay far below
// Number.MAX_SAFE_INTEGER, so parse them as numbers. numeric (money) stays a string on purpose.
types.setTypeParser(types.builtins.INT8, (value) => Number.parseInt(value, 10));
// date (no time, no zone) would become a JS Date at local midnight, shifted when sent as UTC JSON.
// Keep it as the 'YYYY-MM-DD' string PostgreSQL sent.
types.setTypeParser(types.builtins.DATE, (value) => value);

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: config.DB_POOL_MAX,
  idleTimeoutMillis: 30_000,                 // close idle connections after 30 s
  connectionTimeoutMillis: 2_000,            // fail fast when the pool is exhausted
  statement_timeout: 10_000,                 // server-side limit per statement (ms)
  idle_in_transaction_session_timeout: 30_000,
  application_name: 'shop-api',              // visible in pg_stat_activity
});

// An idle client can error (server restart, network). Without a listener, Node crashes.
pool.on('error', (err) => {
  console.error('[db] unexpected error on idle client', err);
});
```

```text
┌─────────────────────┬─────────────┬─────────────┬──────────────────┐
│ Option              │ Default     │ Recommended │ Why              │
╞═════════════════════╪═════════════╪═════════════╪══════════════════╡
│ max                 │ 10          │ 5-20 per    │ Total across all │
│                     │             │ process     │ processes must   │
│                     │             │             │ stay below       │
│                     │             │             │ max_connections  │
│                     │             │             │ (12.14)          │
├─────────────────────┼─────────────┼─────────────┼──────────────────┤
│ connectionTimeoutMi │ 0 (wait     │ 1000-5000   │ An exhausted     │
│ llis                │ forever)    │             │ pool returns an  │
│                     │             │             │ error (503)      │
│                     │             │             │ instead of       │
│                     │             │             │ hanging          │
├─────────────────────┼─────────────┼─────────────┼──────────────────┤
│ idleTimeoutMillis   │ 10000       │ 10000-30000 │ Frees            │
│                     │             │             │ connections      │
│                     │             │             │ after traffic    │
│                     │             │             │ spikes           │
├─────────────────────┼─────────────┼─────────────┼──────────────────┤
│ statement_timeout   │ none        │ 5-30 s for  │ Server cancels   │
│                     │             │ APIs        │ runaway queries  │
│                     │             │             │ (error 57014)    │
├─────────────────────┼─────────────┼─────────────┼──────────────────┤
│ idle_in_transaction │ none        │ 10-60 s     │ Server kills     │
│ _session_timeout    │             │             │ sessions stuck   │
│                     │             │             │ in an open       │
│                     │             │             │ transaction      │
│                     │             │             │ (9.19)           │
├─────────────────────┼─────────────┼─────────────┼──────────────────┤
│ application_name    │ none        │ Service     │ Identify your    │
│                     │             │ name        │ connections in   │
│                     │             │             │ pg_stat_activity │
├─────────────────────┼─────────────┼─────────────┼──────────────────┤
│ maxLifetimeSeconds  │ 0           │ e.g. 1800   │ Recycle          │
│                     │ (unlimited) │ behind load │ connections      │
│                     │             │ balancers   │ periodically     │
└─────────────────────┴─────────────┴─────────────┴──────────────────┘
```

The settings are visible from the database side:

```sql
SELECT application_name, state, count(*)
FROM pg_stat_activity
WHERE datname = 'api_dev' AND application_name = 'shop-api'
GROUP BY 1, 2;
```

```text
 application_name | state | count
------------------+-------+-------
 shop-api         | idle  |     1
(1 row)
```

### Pool statistics

`pool.totalCount`, `pool.idleCount` and `pool.waitingCount` describe the pool at any moment. The example's
health check returns them:

```text
GET /health
{"status":"ok","pool":{"total":1,"idle":1,"waiting":0}}
```

`waiting > 0` for long periods means requests queue for connections: the pool is too small or queries are too
slow (or clients leak).

### Small helper with slow-query logging

```ts
export async function query<R extends pg.QueryResultRow = any>(
  text: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<R>> {
  const started = performance.now();
  try {
    return await pool.query<R>(text, params);
  } finally {
    const ms = performance.now() - started;
    if (ms >= config.DB_SLOW_QUERY_MS) {
      console.warn(`[db] slow query ${ms.toFixed(1)} ms: ${text.replace(/\s+/g, ' ').slice(0, 120)}`);
    }
  }
}
```

With `DB_SLOW_QUERY_MS=0` every query is logged, which is handy while developing:

```text
[db] slow query 14.9 ms: INSERT INTO products (sku, name, price, stock, tags) VALUES ($1, $2, $3, $4, $5) RETURNING id, ...
[db] slow query 1.7 ms: SELECT id, sku, name, price, stock, tags, created_at AS "createdAt", ... FROM products WHERE id = ...
```

The log shows the SQL text, never the parameter values (they may contain personal data).

---

## 13.6 Query results and type conversion

🟢 **Essential**

PostgreSQL sends values as text; `pg` converts some types to JavaScript values and leaves the rest as strings.
Output of one query with the **default** parsers (Node.js running in time zone Asia/Kolkata, UTC+05:30):

```sql
SELECT 42::int AS int4, 42::bigint AS int8, count(*) AS cnt, 19.90::numeric(10,2) AS num,
       1.5::float8 AS float8, true AS bool, '2026-11-29'::date AS d,
       '2026-11-29 10:00+05:30'::timestamptz AS ts, '{"a":1}'::jsonb AS j,
       ARRAY['x','y'] AS arr, NULL::text AS nul, gen_random_uuid() AS uuid, '1 day'::interval AS iv
FROM products;
```

```text
┌────────┬────────────────────┬───────────────────────────────────┐
│ Column │ PostgreSQL type    │ JavaScript value                  │
╞════════╪════════════════════╪═══════════════════════════════════╡
│ int4   │ integer            │ number 42                         │
├────────┼────────────────────┼───────────────────────────────────┤
│ int8   │ bigint             │ string "42"                       │
├────────┼────────────────────┼───────────────────────────────────┤
│ cnt    │ count(*) is bigint │ string "5"                        │
├────────┼────────────────────┼───────────────────────────────────┤
│ num    │ numeric(10,2)      │ string "19.90"                    │
├────────┼────────────────────┼───────────────────────────────────┤
│ float8 │ double precision   │ number 1.5                        │
├────────┼────────────────────┼───────────────────────────────────┤
│ bool   │ boolean            │ boolean true                      │
├────────┼────────────────────┼───────────────────────────────────┤
│ d      │ date               │ Date 2026-11-28T18:30:00.000Z (!) │
├────────┼────────────────────┼───────────────────────────────────┤
│ ts     │ timestamptz        │ Date 2026-11-29T04:30:00.000Z     │
├────────┼────────────────────┼───────────────────────────────────┤
│ j      │ jsonb              │ object {"a":1}                    │
├────────┼────────────────────┼───────────────────────────────────┤
│ arr    │ text[]             │ array ["x","y"]                   │
├────────┼────────────────────┼───────────────────────────────────┤
│ nul    │ NULL               │ null                              │
├────────┼────────────────────┼───────────────────────────────────┤
│ uuid   │ uuid               │ string                            │
├────────┼────────────────────┼───────────────────────────────────┤
│ iv     │ interval           │ PostgresInterval {"days":1}       │
└────────┴────────────────────┴───────────────────────────────────┘
```

### Why bigint and numeric are strings

- A JavaScript `number` is a 64-bit float: integers are exact only up to `Number.MAX_SAFE_INTEGER`
  (9,007,199,254,740,991). `bigint` goes up to 9.2 × 10^18, so a safe default is a string.
- `numeric` is exact decimal (chapter 3.4). Converting `0.1 + 0.2` style values to floats would round money.

What to do:

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Type            │ Recommendation                                   │
╞═════════════════╪══════════════════════════════════════════════════╡
│ bigint ids,     │ Parse to number when values stay below 2^53 (the │
│ count(*)        │ example does), or to BigInt if not               │
├─────────────────┼──────────────────────────────────────────────────┤
│ numeric (money) │ Keep as string in JSON; do arithmetic in SQL, or │
│                 │ with a decimal library (decimal.js, big.js)      │
├─────────────────┼──────────────────────────────────────────────────┤
│ date            │ Parse as string ('YYYY-MM-DD'): a Date at local  │
│                 │ midnight shifts the day                          │
├─────────────────┼──────────────────────────────────────────────────┤
│ timestamptz     │ Date is fine; JSON serializes it as UTC ISO 8601 │
└─────────────────┴──────────────────────────────────────────────────┘
```

Parsers are **global** for the process (`pg.types.setTypeParser`), so set them once in `db.ts`. Alternatives: cast
in SQL (`count(*)::int`, `price::text`), or pass a per-query `types` option.

### ⚠️ The date shift, verified

```ts
console.log((await c.query(`SELECT '2026-11-29'::date AS d`)).rows[0]);
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);
console.log((await c.query(`SELECT '2026-11-29'::date AS d`)).rows[0]);
```

```text
default { d: 2026-11-28T18:30:00.000Z }
as text { d: '2026-11-29' }
```

The default parser builds a `Date` at **local** midnight. In India that is 18:30 UTC of the previous day, and
`res.json()` sends `"2026-11-28T18:30:00.000Z"`: a birthday or due date moves by one day. A server in UTC hides the
bug until somebody runs it elsewhere.

### Values you send

```text
┌────────────────────┬───────────────────────────────────────────────┐
│ JavaScript value   │ Sent to PostgreSQL as                         │
╞════════════════════╪═══════════════════════════════════════════════╡
│ string, number,    │ Text, then converted to the column type       │
│ boolean            │                                               │
├────────────────────┼───────────────────────────────────────────────┤
│ null, undefined    │ NULL                                          │
├────────────────────┼───────────────────────────────────────────────┤
│ Date               │ Timestamp with the local offset (timestamptz  │
│                    │ stores it correctly)                          │
├────────────────────┼───────────────────────────────────────────────┤
│ Array              │ PostgreSQL array literal ({a,b}): works for   │
│                    │ text[], int[], = ANY($1)                      │
├────────────────────┼───────────────────────────────────────────────┤
│ Object             │ JSON text (JSON.stringify): works for         │
│                    │ json/jsonb columns                            │
├────────────────────┼───────────────────────────────────────────────┤
│ Buffer             │ bytea                                         │
└────────────────────┴───────────────────────────────────────────────┘
```

⚠️ An **array** for a `jsonb` column is sent as a PostgreSQL array, not JSON: pass `JSON.stringify(value)` for
jsonb arrays (chapter 10.18).

### Row shape: camelCase in SQL

PostgreSQL uses `snake_case`, JavaScript uses `camelCase`. The example aliases once in SQL:

```ts
const COLUMNS = `id, sku, name, price, stock, tags, created_at AS "createdAt", updated_at AS "updatedAt"`;
```

The double quotes keep the uppercase letter (unquoted identifiers are folded to lowercase).

### Other query options

```ts
// Rows as arrays instead of objects
await client.query({ text: 'SELECT id, sku FROM products ORDER BY id LIMIT 2', rowMode: 'array' });
// Named prepared statement: parsed and planned once per connection, then reused
await client.query({ name: 'product-by-id', text: 'SELECT sku FROM products WHERE id = $1', values: [2] });
```

```text
array rows [ [ '1', 'KB-001' ], [ '2', 'MS-002' ] ]
named [ { sku: 'MS-002' } ]
prepared [ { name: 'product-by-id', statement: 'SELECT sku FROM products WHERE id = $1' } ]
```

The last line comes from `SELECT name, statement FROM pg_prepared_statements` on the same connection. Named
statements live **per connection**; behind PgBouncer in transaction mode they need care (chapter 12.13-12.14).

---

## 13.7 Parameterized queries and SQL injection

🟢 **Essential** — the single most important rule of this chapter.

**Never build SQL by concatenating user input.** Pass values as parameters (`$1`, `$2`, ...). The SQL text and
the values travel **separately**, so the database never parses a value as SQL.

The demo script [scripts/injection-demo.ts](examples/13-express-pg/scripts/injection-demo.ts) runs against a
temporary table:

```ts
const input = "nobody@example.com' OR '1'='1";          // what an attacker types into a form

// 1. VULNERABLE: the input becomes part of the SQL text
const bad = await client.query(`SELECT id, email FROM demo_users WHERE email = '${input}'`);

// 2. SAFE: the input travels separately as a parameter value
const good = await client.query('SELECT id, email FROM demo_users WHERE email = $1', [input]);

// 3. Without parameters pg uses the simple protocol, which runs several statements at once
const stacked = "x'; DROP TABLE demo_users; --";
await client.query(`SELECT id FROM demo_users WHERE email = '${stacked}'`);

// 4. With parameters (extended protocol) multiple statements are refused outright
await client.query('SELECT $1::int; SELECT 2', [1]);
```

```text
concatenated  -> [
  { id: 1, email: 'asha@example.com' },
  { id: 2, email: 'ben@example.com' }
]
parameterized -> []
after stacked -> { still_there: null }
params + ;    -> 42601 cannot insert multiple commands into a prepared statement
```

1. The concatenated query became `WHERE email = 'nobody@example.com' OR '1'='1'`: **every user** is returned (think
   "log in without a password").
2. The parameterized query searched for a user whose email is literally that string: none.
3. The stacked attack **dropped the table**: `to_regclass` returns `NULL` afterwards.
4. Parameterized calls cannot carry a second statement at all.

```mermaid
flowchart LR
    subgraph Concatenation
      A1["sql = 'SELECT ... WHERE email = ' + input"] --> B1["Parser sees the attacker's SQL"]
    end
    subgraph Parameters
      A2["text: SELECT ... WHERE email = $1"] --> B2[Parser sees only your SQL]
      V2["values: [input]"] --> C2[Bound later as data]
    end
```

### Template literals are concatenation too

```ts
// ❌ Still injection: ${} builds a string before pg sees it
await pool.query(`SELECT * FROM products WHERE sku = '${req.query.sku}'`);
// ✅
await pool.query('SELECT * FROM products WHERE sku = $1', [req.query.sku]);
```

### What parameters cannot replace

Parameters replace **values only**. Table names, column names, `ASC`/`DESC` and keywords cannot be `$n`. Choose
them from a **whitelist** in code:

```ts
// From src/repositories/products.ts
const SORTS = {
  newest:     { orderBy: 'created_at DESC, id DESC', key: 'created_at', op: '<' },
  price_asc:  { orderBy: 'price ASC, id ASC',        key: 'price',      op: '>' },
  price_desc: { orderBy: 'price DESC, id DESC',      key: 'price',      op: '<' },
} as const;
// ...and Zod accepts only z.enum(['newest', 'price_asc', 'price_desc'])
```

If you truly need a dynamic identifier, quote it with `client.escapeIdentifier(name)` (and still check it against
the list of allowed columns).

### Common parameter patterns

```text
┌────────────────┬───────────────────────────┬───────────────────────┐
│ Need           │ Do                        │ Don't                 │
╞════════════════╪═══════════════════════════╪═══════════════════════╡
│ List of ids    │ WHERE id = ANY($1) with   │ IN (${ids.join(',')}) │
│                │ [1, 2, 3]                 │                       │
├────────────────┼───────────────────────────┼───────────────────────┤
│ Contains       │ name ILIKE $1 with '%' +  │ ILIKE '%${q}%'        │
│ search         │ escaped + '%'             │                       │
├────────────────┼───────────────────────────┼───────────────────────┤
│ Optional       │ Build "col = $n" pieces + │ Concatenate values    │
│ filters        │ push params               │                       │
├────────────────┼───────────────────────────┼───────────────────────┤
│ Bulk insert    │ unnest($1::int[],         │ One INSERT per row in │
│                │ $2::text[])               │ a loop                │
├────────────────┼───────────────────────────┼───────────────────────┤
│ Dynamic column │ Whitelist object          │ ORDER BY              │
│ (sort)         │                           │ ${req.query.sort}     │
├────────────────┼───────────────────────────┼───────────────────────┤
│ LIMIT / OFFSET │ LIMIT $1 (values are      │ LIMIT ${n}            │
│                │ allowed)                  │                       │
└────────────────┴───────────────────────────┴───────────────────────┘
```

**LIKE wildcards are not SQL injection, but still user input.** `%` and `_` in a search box would match anything.
Escape them (chapter 2.4):

```ts
const likeContains = (s: string) => '%' + s.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
```

The integration test checks both points: the classic attack string and a lone `%` return 0 products.

### 🍃 MongoDB comparison

MongoDB has no SQL, but it has **operator injection**: `User.find({ email: req.body.email })` with a body of
`{"email": {"$ne": null}}` matches every user. The fix is the same idea: **validate types** (Zod) so a field that
should be a string cannot be an object, and keep query structure in code, never in input.

---

## 13.8 Project structure

🟡 **Important**

```text
examples/13-express-pg/
├── src/
│   ├── config.ts            env variables, validated (Zod)
│   ├── db.ts                pool, parsers, query(), withTransaction()
│   ├── errors.ts            errors -> HTTP status mapping
│   ├── validation.ts        request schemas (Zod)
│   ├── repositories/
│   │   ├── products.ts      SQL for products
│   │   └── orders.ts        SQL for orders (transactions)
│   ├── app.ts               routes + error middleware
│   └── server.ts            listen + graceful shutdown
├── test/api.test.ts         integration tests (node:test + fetch)
├── migrations/*.sql         plain SQL migrations
├── scripts/                 migrate, injection-demo, listen-demo
└── package.json, tsconfig.json, .env.example
```

```mermaid
flowchart TD
    HTTP[HTTP request] --> Route[app.ts route<br/>parse input with Zod]
    Route --> Repo[repositories/*.ts<br/>SQL + parameters]
    Repo --> DB[db.ts<br/>pool / withTransaction]
    DB --> PG[(PostgreSQL)]
    Route -. thrown errors .-> EM[error middleware<br/>errors.ts toHttpError]
    Repo -. HttpError / DatabaseError .-> EM
    EM --> Resp[JSON error response]
```

Each layer has one job:

```text
┌─────────────────┬────────────────────────────────┬─────────────────┐
│ Layer           │ Knows about                    │ Does not know   │
│                 │                                │ about           │
╞═════════════════╪════════════════════════════════╪═════════════════╡
│ Routes (app.ts) │ HTTP, status codes, validation │ SQL             │
│                 │ schemas                        │                 │
├─────────────────┼────────────────────────────────┼─────────────────┤
│ Repositories    │ SQL, parameters, transactions  │ Express req/res │
├─────────────────┼────────────────────────────────┼─────────────────┤
│ db.ts           │ Pool, connections, retries     │ Business rules  │
├─────────────────┼────────────────────────────────┼─────────────────┤
│ errors.ts       │ Error codes and constraint     │ Routes          │
│                 │ names                          │                 │
└─────────────────┴────────────────────────────────┴─────────────────┘
```

Repositories that take plain arguments are easy to reuse from scripts, jobs and tests.

---

## 13.9 Configuration and request validation

🟢 **Essential**

### Environment variables, validated at startup

```ts
// src/config.ts
import { z } from 'zod';

const Env = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.coerce.number().int().positive().default(3000),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  DB_SLOW_QUERY_MS: z.coerce.number().int().nonnegative().default(200),
});

export const config = Env.parse(process.env);
```

A missing `DATABASE_URL` stops the process at startup with a clear message, instead of failing on the first request.

### Request bodies

Validate **before** SQL runs. The database constraints remain the final guard (chapter 5), but Zod gives better
messages and rejects wrong **types** (an object where a string belongs).

```ts
// src/validation.ts
const money = z
  .union([z.string(), z.number()])
  .transform((v) => String(v))
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Must be a non-negative amount with at most 2 decimals');

// Field rules WITHOUT defaults, shared by create and update.
const ProductFields = z.object({
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(200),
  price: money,
  stock: z.number().int().nonnegative(),
  tags: z.array(z.string().trim().min(1)).max(20),
});

// Create: defaults for optional fields.
export const ProductCreate = ProductFields.extend({
  stock: ProductFields.shape.stock.default(0),
  tags: ProductFields.shape.tags.default([]),
});

// Update (PATCH): every field optional and NO defaults.
export const ProductUpdate = ProductFields.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');
```

`money` keeps prices as **strings** end to end: `"19.90"` goes into `numeric(10,2)` and comes back as `"19.90"`,
never `19.9` or `19.899999`.

### 🐛 Real bug: PATCH silently reset other fields

The first version used `ProductCreate.partial()` for updates. It looked right and type-checked. Testing with curl
showed:

```text
PATCH /products/6  {"price":"119.00"}
-> {"id":6,...,"price":"119.00","stock":0,"tags":[],...}      stock was 10, tags were ["audio"]

PATCH /products/6  {}
-> 200 (accepted an empty update)
```

**Cause:** `.partial()` makes fields optional but **keeps their `.default()`**. A missing `stock` was filled with
`0` and a missing `tags` with `[]`, so the repository updated them. The server log confirmed it:

```text
UPDATE products SET price = $1, stock = $2, tags = $3 WHERE id = $4 RETURNING ...
```

**Fix:** keep field rules without defaults (`ProductFields`), add defaults only for create, build the update schema
from the default-free fields, and reject empty updates. After the fix:

```text
PATCH /products/6  {"price":"119.00"}
-> {"id":6,"sku":"HP-006","name":"Headphones","price":"119.00","stock":10,"tags":["audio"],...}

PATCH /products/6  {}
-> {"error":"Invalid request.","details":[{"path":"","message":"Nothing to update"}]} [400]
```

A regression test now protects it ("PATCH changes only the fields that were sent"). Lesson: for `PATCH`, **absent**
means "do not touch". Never let a default stand in for absence.

---

## 13.10 A CRUD repository

🟢 **Essential**

Every function takes plain values, runs parameterized SQL and returns plain objects. Excerpts from
[src/repositories/products.ts](examples/13-express-pg/src/repositories/products.ts):

### Read one

```ts
export async function getProduct(id: number): Promise<Product> {
  const { rows } = await query<Product>(`SELECT ${COLUMNS} FROM products WHERE id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Product not found.');
  return rows[0];
}
```

`${COLUMNS}` is a constant from our own code, not user input, so interpolating it is safe.

### Create with RETURNING

```ts
export async function createProduct(input: { sku: string; name: string; price: string; stock: number; tags: string[] }) {
  const { rows } = await query<Product>(
    `INSERT INTO products (sku, name, price, stock, tags)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [input.sku, input.name, input.price, input.stock, input.tags],   // JS array -> text[]
  );
  return rows[0];
}
```

`RETURNING` sends back the inserted row, with the generated `id`, defaults and trigger changes, in the same round
trip (no second `SELECT`).

```text
POST /products {"sku":"HP-006","name":"Headphones","price":"129.00","stock":10,"tags":["audio"]}
{"id":6,"sku":"HP-006","name":"Headphones","price":"129.00","stock":10,"tags":["audio"],
 "createdAt":"2026-11-29T16:06:08.352Z","updatedAt":"2026-11-29T16:06:08.352Z"} [201]
```

### Partial update: build SET from a whitelist

```ts
// Only these fields may be updated, and only through these column names.
const UPDATABLE = { sku: 'sku', name: 'name', price: 'price', stock: 'stock', tags: 'tags' } as const;

export async function updateProduct(id: number, patch: Partial<Record<keyof typeof UPDATABLE, unknown>>) {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [field, column] of Object.entries(UPDATABLE)) {
    const value = patch[field as keyof typeof UPDATABLE];
    if (value !== undefined) {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    }
  }
  params.push(id);
  const { rows } = await query<Product>(
    `UPDATE products SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${COLUMNS}`,
    params,
  );
  if (!rows[0]) throw new HttpError(404, 'Product not found.');
  return rows[0];
}
```

Column names come from `UPDATABLE` (our code); values become `$1`, `$2`, ... The `updated_at` trigger
(chapter 11) sets the timestamp, so the application cannot forget it.

### Delete

```ts
export async function deleteProduct(id: number): Promise<void> {
  const { rowCount } = await query('DELETE FROM products WHERE id = $1', [id]);
  if (rowCount === 0) throw new HttpError(404, 'Product not found.');
}
```

```text
DELETE /products/1   {"error":"Related record missing or still in use."} [409]   (ordered before: FK)
DELETE /products/6   [204]
```

### Upsert

When "create or update" is the intent, use one atomic statement instead of `SELECT` then `INSERT`
(chapter 5.12):

```sql
INSERT INTO products (sku, name, price) VALUES ($1, $2, $3)
ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, price = EXCLUDED.price
RETURNING id;
```

---

## 13.11 Pagination, sorting and search

🟡 **Important**

`OFFSET` pagination gets slower with every page and skips or repeats rows when data changes (chapter 2.8).
The API uses **keyset (cursor) pagination**: "give me the rows after the last one I saw".

```ts
export async function listProducts(opts: { limit: number; cursor?: string; q?: string; sort: Sort }) {
  const sort = SORTS[opts.sort];
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts.q) {
    params.push(likeContains(opts.q));
    where.push(`name ILIKE $${params.length}`);
  }
  if (opts.cursor) {
    const [value, id] = decodeCursor(opts.cursor);
    params.push(value, id);
    // Row comparison = keyset pagination. For ASC sorts the operator is '>'.
    where.push(`(${sort.key}, id) ${sort.op} ($${params.length - 1}, $${params.length})`);
  }
  params.push(opts.limit + 1);            // fetch one extra row to know if there is a next page

  const sql = `
    SELECT ${COLUMNS} FROM products
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${sort.orderBy}
    LIMIT $${params.length}`;

  const { rows } = await query<Product>(sql, params);
  const hasMore = rows.length > opts.limit;
  const items = hasMore ? rows.slice(0, opts.limit) : rows;
  const last = items.at(-1);
  const nextCursor = hasMore && last
    ? encodeCursor(sort.key === 'created_at' ? last.createdAt.toISOString() : last.price, last.id)
    : null;
  return { items, nextCursor };
}
```

Key points:

- **`id` is the tie-breaker**: two products with the same price still have a strict order.
- **`limit + 1`** tells whether another page exists, without `count(*)`.
- The cursor is opaque to clients: base64url of `[lastValue, lastId]`. A tampered cursor gives `400 Invalid cursor.`
  (and its values are parameters anyway).
- The index `products (created_at DESC, id DESC)` serves the default sort directly (chapter 8).

```text
GET /products?limit=2
{
  "items": [
    { "id": 5, "sku": "CB-005", "name": "USB-C Cable", "price": "9.99", ... },
    { "id": 4, "sku": "DK-004", "name": "Standing Desk", "price": "449.00", ... }
  ],
  "nextCursor": "WyIyMDI2LTExLTA0VDEwOjAwOjAwLjAwMFoiLDRd"
}
cursor decoded: ["2026-11-04T10:00:00.000Z",4]

GET /products?limit=2&cursor=WyIy...   -> [(3, 'MN-003'), (2, 'MS-002')], nextCursor present
GET /products?q=mo&sort=price_asc      -> [('MS-002', 'Wireless Mouse', '24.50'), ('MN-003', '27-inch Monitor', '279.00')]
```

The search matched "**Mo**use" and "**Mo**nitor" case-insensitively. For large tables, `ILIKE '%...%'` needs a
trigram index; the example adds one as a migration (section 13.17).

---

## 13.12 Transactions: placing an order

🟢 **Essential**

Placing an order touches three tables. Either all changes happen or none do (chapter 9).

### ⚠️ The classic mistake: BEGIN through pool.query

```ts
await pool.query('BEGIN');
await Promise.all([1, 2, 3].map((n) => pool.query('INSERT INTO tx_demo VALUES ($1)', [n])));
await pool.query('ROLLBACK');
```

```text
after ROLLBACK, rows kept: 2
sessions [
  { state: 'active', count: 1 },
  { state: 'idle', count: 1 },
  { state: 'idle in transaction', count: 1 }
]
```

Each `pool.query` may use a **different connection**. The `BEGIN` landed on one connection, two inserts on others
(committed immediately, so the `ROLLBACK` could not undo them), and one connection was left **idle in
transaction**, holding its snapshot and locks. Sequential code often appears to work, because the pool happens to
reuse the same idle connection, so this bug appears under load.

### The helper: one client for the whole transaction

`withTransaction` (from [src/db.ts](examples/13-express-pg/src/db.ts), explained in chapter 9.21):

```ts
const RETRYABLE = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

export async function withTransaction<T>(
  fn: (tx: pg.PoolClient) => Promise<T>,
  { isolation = 'READ COMMITTED' as Isolation, maxAttempts = 3 } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      if (RETRYABLE.has(err?.code) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, Math.random() * 20 * 2 ** attempt));
        continue;
      }
      throw err;
    } finally {
      client.release();
    }
  }
}
```

`isolation` comes from a TypeScript union of three constants, never from input, so interpolating it is safe.

### Placing the order

```mermaid
sequenceDiagram
    participant API as placeOrder()
    participant DB as PostgreSQL
    API->>DB: BEGIN
    API->>DB: SELECT ... FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE
    Note over API: check existence (422) and stock (409)
    API->>DB: INSERT INTO orders ... RETURNING id
    API->>DB: INSERT INTO order_items SELECT ... FROM unnest($2, $3)
    API->>DB: UPDATE products SET stock = stock - qty FROM unnest(...)
    API->>DB: SELECT order as JSON (getOrder on the same client)
    API->>DB: COMMIT
```

```ts
export async function placeOrder(input: OrderInput) {
  // Merge duplicate lines and sort by product id: consistent lock order prevents deadlocks (9.17).
  const qty = new Map<number, number>();
  for (const it of input.items) qty.set(it.productId, (qty.get(it.productId) ?? 0) + it.quantity);
  const productIds = [...qty.keys()].sort((a, b) => a - b);

  return withTransaction(async (tx) => {
    // 1. Lock the products we sell, in id order, and read current price and stock.
    const { rows: products } = await tx.query<{ id: number; price: string; stock: number }>(
      'SELECT id, price, stock FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE',
      [productIds],
    );
    if (products.length !== productIds.length) throw new HttpError(422, 'One or more products do not exist.');

    for (const p of products) {
      if (p.stock < qty.get(p.id)!) {
        throw new HttpError(409, `Not enough stock for product ${p.id}.`, { productId: p.id, available: p.stock });
      }
    }

    // 2. Create the order (a missing customer raises 23503 -> mapped by the constraint name).
    const { rows: [order] } = await tx.query<{ id: number; placedAt: Date }>(
      'INSERT INTO orders (customer_id) VALUES ($1) RETURNING id, placed_at AS "placedAt"',
      [input.customerId],
    );

    // 3. Insert all lines in ONE statement with unnest(), copying the current price (snapshot, 4.9).
    await tx.query(
      `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
       SELECT $1, p.id, i.quantity, p.price
       FROM unnest($2::bigint[], $3::int[]) AS i(product_id, quantity)
       JOIN products p ON p.id = i.product_id`,
      [order.id, productIds, productIds.map((id) => qty.get(id))],
    );

    // 4. Decrement stock in one statement; CHECK (stock >= 0) is the last line of defence.
    await tx.query(
      `UPDATE products p SET stock = p.stock - i.quantity
       FROM unnest($1::bigint[], $2::int[]) AS i(product_id, quantity)
       WHERE p.id = i.product_id`,
      [productIds, productIds.map((id) => qty.get(id))],
    );

    return getOrder(order.id, tx);
  });
}
```

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Technique                   │ Why                                  │
╞═════════════════════════════╪══════════════════════════════════════╡
│ One client (tx) for every   │ All statements belong to the same    │
│ statement                   │ transaction                          │
├─────────────────────────────┼──────────────────────────────────────┤
│ FOR UPDATE on products      │ Concurrent orders for the same       │
│                             │ product wait; no overselling         │
├─────────────────────────────┼──────────────────────────────────────┤
│ Lock in id order            │ Two orders with the same products    │
│                             │ cannot deadlock                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Price copied into           │ The order keeps its price when the   │
│ order_items                 │ product price changes                │
├─────────────────────────────┼──────────────────────────────────────┤
│ unnest() for all lines      │ Constant number of round trips,      │
│                             │ whatever the cart size               │
├─────────────────────────────┼──────────────────────────────────────┤
│ getOrder(order.id, tx)      │ Reads the uncommitted order through  │
│                             │ the same transaction                 │
├─────────────────────────────┼──────────────────────────────────────┤
│ HttpError thrown inside     │ Triggers ROLLBACK; the error         │
│                             │ middleware maps it to 409/422        │
└─────────────────────────────┴──────────────────────────────────────┘
```

`getOrder` builds the whole response in **one** query with `jsonb_agg` (chapter 6.18), no N+1:

```text
POST /orders {"customerId":1,"items":[{"productId":1,"quantity":2},{"productId":2,"quantity":1}]}
{"id":1,"status":"pending","placedAt":"2026-11-29T16:06:08.477Z","customer":{"id":1,"name":"Asha Rao"},
 "items":[{"name":"Mechanical Keyboard","quantity":2,"productId":1,"unitPrice":"89.99"},
          {"name":"Wireless Mouse","quantity":1,"productId":2,"unitPrice":"24.50"}],
 "total":"204.48"} [201]

POST /orders {"customerId":1,"items":[{"productId":3,"quantity":5}]}
{"error":"Not enough stock for product 3.","details":{"productId":3,"available":2}} [409]

POST /orders {"customerId":999,"items":[{"productId":2,"quantity":1}]}
{"error":"Customer does not exist.","details":{"field":"customerId"}} [422]
```

The total `204.48` is computed by PostgreSQL in `numeric` and sent as text: exact.

### Proving it under concurrency

The monitor MN-003 has stock **2**. The test fires **6 orders at the same moment**:

```ts
const results = await Promise.all(
  Array.from({ length: 6 }, () => post('/orders', { customerId: 2, items: [{ productId: 3, quantity: 1 }] })),
);
// statuses sorted: [201, 201, 409, 409, 409, 409]; stock afterwards: 0
```

Without `FOR UPDATE`, several transactions could read `stock = 2` at the same time and all pass the check. With it,
they queue on the row lock, and each one sees the stock left by the previous one. If the application check were
missing, `CHECK (stock >= 0)` would still reject the update (error 23514).

### Rules for code inside a transaction

- Do **not** call external services (payment, email, HTTP) inside: the transaction (and its locks) would stay open
  while waiting, and a retry would repeat the call. Do them after `COMMIT`, or use an outbox table (chapter 9.22).
- Keep it short: `idle_in_transaction_session_timeout` kills a session that idles too long.
- Never run two queries **in parallel** on the same client (`Promise.all` on `tx`): a connection runs one statement at
  a time, and pg queues them anyway.

### 🍃 MongoDB comparison

```ts
// MongoDB
await session.withTransaction(async () => {
  await Product.updateOne({ _id, stock: { $gte: qty } }, { $inc: { stock: -qty } }, { session });
  await Order.create([{ customer, items }], { session });
});
```

The shape is the same: a callback, automatic retry for transient errors, and the session (MongoDB) or the client
(PostgreSQL) passed to every operation. Forgetting `{ session }` in MongoDB is the same bug as using `pool.query`
inside a PostgreSQL transaction.

---

## 13.13 Turning database errors into HTTP responses

🟢 **Essential**

`pg` throws a `DatabaseError` with useful fields. The duplicate SKU, a negative price and a non-numeric id:

```text
error {
  name: 'DatabaseError',
  code: '23505',
  constraint: 'products_sku_key',
  table: 'products',
  detail: 'Key (sku)=(KB-001) already exists.',
  message: 'duplicate key value violates unique constraint "products_sku_key"'
}
error {
  code: '23514',
  constraint: 'products_price_non_negative',
  message: 'new row for relation "products" violates check constraint "products_price_non_negative"'
}
error { code: '22P02', message: 'invalid input syntax for type bigint: "abc"' }
```

```text
┌──────────────┬─────────────────────────────────────────────────────┐
│ Field        │ Content                                             │
╞══════════════╪═════════════════════════════════════════════════════╡
│ code         │ SQLSTATE, five characters: the stable thing to      │
│              │ switch on                                           │
├──────────────┼─────────────────────────────────────────────────────┤
│ constraint   │ Constraint name (unique, check, foreign key,        │
│              │ exclusion)                                          │
├──────────────┼─────────────────────────────────────────────────────┤
│ table,       │ Where it happened (when applicable)                 │
│ column       │                                                     │
├──────────────┼─────────────────────────────────────────────────────┤
│ detail       │ Extra explanation; may contain user data, so do not │
│              │ send it to clients                                  │
├──────────────┼─────────────────────────────────────────────────────┤
│ message      │ Human-readable error; can change between versions   │
│              │ and languages                                       │
└──────────────┴─────────────────────────────────────────────────────┘
```

### Mapping in one place

```ts
// src/errors.ts (excerpt)
const CONSTRAINTS: Record<string, { status: number; message: string; field?: string }> = {
  products_sku_key:            { status: 409, message: 'A product with this SKU already exists.', field: 'sku' },
  products_price_non_negative: { status: 422, message: 'Price cannot be negative.', field: 'price' },
  products_stock_non_negative: { status: 409, message: 'Not enough stock.', field: 'stock' },
  customers_email_key:         { status: 409, message: 'This email is already registered.', field: 'email' },
  orders_customer_fkey:        { status: 422, message: 'Customer does not exist.', field: 'customerId' },
};

export function toHttpError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;

  // Errors thrown by express.json(): malformed JSON (400), body too large (413).
  // They carry an HTTP status and expose = true (they come from the http-errors package).
  if (isClientHttpError(err)) {
    return new HttpError(err.status, err.type === 'entity.parse.failed' ? 'Malformed JSON body.' : err.message);
  }

  if (err instanceof ZodError) {
    return new HttpError(400, 'Invalid request.', err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }

  if (err instanceof pg.DatabaseError) {
    const known = err.constraint ? CONSTRAINTS[err.constraint] : undefined;
    if (known) return new HttpError(known.status, known.message, known.field ? { field: known.field } : undefined);

    switch (err.code) {
      case '23505': return new HttpError(409, 'Duplicate value.');
      case '23503': return new HttpError(409, 'Related record missing or still in use.');
      case '23514': return new HttpError(422, 'Invalid value.');
      case '23502': return new HttpError(422, `Missing required field: ${err.column}`);
      case '22P02': return new HttpError(400, 'Invalid input syntax.');
      case '57014': return new HttpError(503, 'The database took too long to respond.');
    }
  }

  // Pool exhausted (connectionTimeoutMillis) and anything unexpected
  if (err instanceof Error && err.message.includes('timeout exceeded when trying to connect')) {
    return new HttpError(503, 'Service temporarily overloaded.');
  }
  return new HttpError(500, 'Internal server error.');
}
```

```text
┌───────────┬─────────────────────────┬────────┬─────────────────────┐
│ SQLSTATE  │ Name                    │ HTTP   │ Typical cause       │
╞═══════════╪═════════════════════════╪════════╪═════════════════════╡
│ 23505     │ unique_violation        │ 409    │ Duplicate email,    │
│           │                         │        │ SKU, slug           │
├───────────┼─────────────────────────┼────────┼─────────────────────┤
│ 23503     │ foreign_key_violation   │ 409 /  │ Unknown parent id;  │
│           │                         │ 422    │ deleting a          │
│           │                         │        │ referenced row      │
├───────────┼─────────────────────────┼────────┼─────────────────────┤
│ 23514     │ check_violation         │ 422    │ Value outside       │
│           │                         │        │ allowed range       │
├───────────┼─────────────────────────┼────────┼─────────────────────┤
│ 23502     │ not_null_violation      │ 422    │ Required field      │
│           │                         │        │ missing             │
├───────────┼─────────────────────────┼────────┼─────────────────────┤
│ 22P02     │ invalid_text_representa │ 400    │ "abc" where a       │
│           │ tion                    │        │ number or uuid      │
│           │                         │        │ belongs             │
├───────────┼─────────────────────────┼────────┼─────────────────────┤
│ 40001 /   │ serialization /         │ Retry, │ Concurrent          │
│ 40P01     │ deadlock                │ then   │ transactions        │
│           │                         │ 503    │                     │
├───────────┼─────────────────────────┼────────┼─────────────────────┤
│ 57014     │ query_canceled          │ 503    │ statement_timeout   │
│           │                         │        │ reached             │
├───────────┼─────────────────────────┼────────┼─────────────────────┤
│ 53300     │ too_many_connections    │ 503    │ max_connections     │
│           │                         │        │ reached (pool too   │
│           │                         │        │ large)              │
└───────────┴─────────────────────────┴────────┴─────────────────────┘
```

Constraint names give precise messages; the code is the fallback. Note how the same foreign key error becomes 422
for `orders_customer_fkey` (bad input) but 409 for deleting a referenced product (conflict with existing data).

### 🐛 Real bug: malformed JSON returned 500

Sending a broken body (`{"sku":`) returned `{"error":"Internal server error."} [500]` and logged a stack trace. The
JSON parser of `express.json()` throws an error with `status: 400`, `expose: true` and
`type: 'entity.parse.failed'`; the first version of `toHttpError` only knew `HttpError`, `ZodError` and
`DatabaseError`. After adding `isClientHttpError`:

```text
POST /products  body: {"sku":                   -> 400 {"error":"Malformed JSON body."}
POST /products  body over the 100kb limit       -> 413 {"error":"request entity too large"}
```

```ts
function isClientHttpError(err: unknown): err is Error & { status: number; type?: string } {
  const e = err as { status?: unknown; expose?: unknown };
  return err instanceof Error && typeof e.status === 'number' && e.status >= 400 && e.status < 500 && e.expose === true;
}
```

A test covers both cases. Lesson: client mistakes should never be 5xx; 5xx means "our bug", and alerts fire on it.

### Never leak internals

The error middleware logs the real error for 5xx and sends only the safe message. Database messages reveal table
names, constraint names and sometimes data (`Key (email)=(asha@example.com) already exists.`).

---

## 13.14 Wiring it into Express 5

🟢 **Essential**

```ts
// src/app.ts
import express from 'express';
import { pool } from './db.js';
import { toHttpError } from './errors.js';
import { IdParam, ListQuery, OrderCreate, ProductCreate, ProductUpdate } from './validation.js';
import * as products from './repositories/products.js';
import * as orders from './repositories/orders.js';

export const app = express();
app.use(express.json({ limit: '100kb' }));

// Readiness check: can we get a connection and run a query?
app.get('/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok', pool: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount } });
});

app.get('/products', async (req, res) => {
  res.json(await products.listProducts(ListQuery.parse(req.query)));
});

app.get('/products/:id', async (req, res) => {
  res.json(await products.getProduct(IdParam.parse(req.params.id)));
});

app.post('/products', async (req, res) => {
  res.status(201).json(await products.createProduct(ProductCreate.parse(req.body)));
});

app.patch('/products/:id', async (req, res) => {
  res.json(await products.updateProduct(IdParam.parse(req.params.id), ProductUpdate.parse(req.body)));
});

// ... DELETE /products/:id, GET /products/export.csv, POST /orders, GET /orders/:id

// Express 5 forwards rejected promises from async handlers here (Express 4 needed a wrapper).
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const httpErr = toHttpError(err);
  if (httpErr.status >= 500) console.error(err);               // log the real error, never send it
  res.status(httpErr.status).json({ error: httpErr.message, details: httpErr.details });
});
```

Routes are one line each: parse input, call the repository, send the result. Every failure, whether Zod, HttpError
or DatabaseError, is **thrown**, and the error middleware decides the response.

```text
POST /products {"sku":"","name":"X","price":"-1"}
{"error":"Invalid request.","details":[
  {"path":"sku","message":"Too small: expected string to have >=1 characters"},
  {"path":"price","message":"Must be a non-negative amount with at most 2 decimals"}]} [400]

POST /products {"sku":"HP-006","name":"Again","price":5}
{"error":"A product with this SKU already exists.","details":{"field":"sku"}} [409]

GET /products/999   {"error":"Product not found."} [404]
GET /products/abc   400 "Invalid input: expected number, received NaN"
```

### Express 4 vs Express 5

```text
┌────────────────────┬───────────────────────────┬───────────────────┐
│                    │ Express 4                 │ Express 5         │
╞════════════════════╪═══════════════════════════╪═══════════════════╡
│ Rejected promise   │ Unhandled rejection;      │ Passed to error   │
│ in async handler   │ request hangs             │ middleware        │
├────────────────────┼───────────────────────────┼───────────────────┤
│ Usual workaround   │ express-async-errors or a │ Not needed        │
│                    │ wrapper                   │                   │
├────────────────────┼───────────────────────────┼───────────────────┤
│ req.query          │ Mutable object            │ Getter; parse it  │
│                    │                           │ into a new object │
└────────────────────┴───────────────────────────┴───────────────────┘
```

In Express 4, wrap handlers: `const h = (fn) => (req, res, next) => fn(req, res, next).catch(next);`.

### Request-scoped work

Avoid holding a pooled client for the whole request (for example, "check out in a middleware, release at the
end"). It occupies a connection while the request waits for other I/O. Check out only around the statements that need
the same connection (transactions, COPY), and use `pool.query` otherwise.

---

## 13.15 Streaming large results with COPY

🔵 **Optional** · 🟡 **Important** for exports and imports

Loading 1 million rows into an array and then sending them can use gigabytes of memory. `COPY ... TO STDOUT` sends
rows as a stream; `pg-copy-streams` exposes it as a Node.js readable stream that you pipe into the HTTP response.

```ts
import { pipeline } from 'node:stream/promises';
import { to as copyTo } from 'pg-copy-streams';

export async function exportProductsCsv(out: Writable): Promise<void> {
  const client = await pool.connect();
  try {
    const source = client.query(copyTo(
      `COPY (SELECT sku, name, price, stock FROM products ORDER BY id) TO STDOUT WITH (FORMAT csv, HEADER)`,
    ));
    await pipeline(source, out);       // back-pressure, error propagation, cleanup
  } finally {
    client.release();
  }
}

// route
app.get('/products/export.csv', async (_req, res) => {
  res.type('text/csv');
  await products.exportProductsCsv(res);
});
```

```text
HTTP/1.1 200 OK
Content-Type: text/csv; charset=utf-8
Transfer-Encoding: chunked

sku,name,price,stock
KB-001,Mechanical Keyboard,89.99,23
MS-002,Wireless Mouse,24.50,119
MN-003,27-inch Monitor,279.00,2
DK-004,Standing Desk,449.00,5
CB-005,USB-C Cable,9.99,500
HP-006,Headphones,129.00,10
```

- PostgreSQL formats the CSV (quoting, escaping), which is fast and correct.
- `pipeline` respects **back-pressure**: when the client downloads slowly, reading from PostgreSQL pauses.
- For the opposite direction, `copyFrom('COPY products (sku, name, price) FROM STDIN WITH (FORMAT csv)')` imports a
  file far faster than individual `INSERT`s.
- For row-by-row processing in JavaScript, `pg-cursor` / `pg-query-stream` read a query in batches.

---

## 13.16 LISTEN / NOTIFY from Node.js

🔵 **Optional**

Chapter 11.20 explains the mechanism (a trigger calls `pg_notify`; listeners receive the message after commit).
In Node.js, listen on a **dedicated `Client`**, not a pooled one: a pooled connection goes back to the pool and may
be closed or reused, and the subscription would be lost.

```ts
// scripts/listen-demo.ts
const listener = new pg.Client({ connectionString: process.env.DATABASE_URL });
await listener.connect();
listener.on('notification', (msg) => {
  console.log('received', msg.channel, JSON.parse(msg.payload ?? '{}'));
});
await listener.query('LISTEN stock_changed');

// Somebody else (another process, a trigger) sends a notification:
await pool.query(`SELECT pg_notify('stock_changed', json_build_object('productId', $1::int, 'stock', $2::int)::text)`, [3, 0]);
```

```text
received stock_changed { productId: 3, stock: 0 }
```

In production, reconnect on `error`/`end` and run `LISTEN` again; notifications sent while disconnected are lost,
so use them as a "something changed, go and look" signal, not as a durable queue (chapter 9.15 `SKIP LOCKED` queues
are durable).

---

## 13.17 Migrations and seed data

🟡 **Important** — chapter 14 compares migration tools in depth.

A **migration** is a versioned change to the schema, stored in the repository, applied in order to every database
(development, CI, staging, production), each one exactly once. Never change production by hand.

### A minimal runner (to understand what tools do)

```ts
// scripts/migrate.ts (npm run migrate)
const dir = new URL('../migrations/', import.meta.url);
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  // Only one runner at a time, even if two deploys start together (chapter 9 advisory locks).
  await client.query('SELECT pg_advisory_lock(727001)');
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name       text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now())`);
  const { rows } = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.name));

  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await readFile(new URL(file, dir), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);                               // simple protocol: many statements OK
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log('applied', file);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('FAILED', file);
      throw err;
    }
  }
  console.log('up to date:', files.length, 'migration(s)');
} finally {
  await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
  await client.end();
}
```

Migration files are plain SQL, for example `migrations/0002_products_search_index.sql`:

```sql
-- Speeds up name ILIKE '%...%' searches (chapter 8: pg_trgm + GIN).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
```

Verified behaviour:

```text
$ npm run migrate
applied 0001_product_reviews.sql
applied 0002_products_search_index.sql
up to date: 2 migration(s)

$ npm run migrate                       # second run: nothing to do
up to date: 2 migration(s)

# a broken migration: CREATE TABLE should_not_exist (id int); SELECT 1/0;
FAILED 0003_broken.sql
error: division by zero
```

```sql
SELECT to_regclass('should_not_exist') IS NULL AS rolled_back, count(*) FROM schema_migrations;
```

```text
 rolled_back | count
-------------+-------
 t           |     2
```

Because PostgreSQL DDL is **transactional** (chapter 9.7), a failed migration leaves no half-created tables.

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Rule                               │ Why                           │
╞════════════════════════════════════╪═══════════════════════════════╡
│ Never edit a migration that has    │ Other databases already ran   │
│ been applied anywhere              │ the old version; write a new  │
│                                    │ one                           │
├────────────────────────────────────┼───────────────────────────────┤
│ One logical change per file,       │ Predictable order and review  │
│ ordered names (0001_, 0002_ or     │                               │
│ timestamps)                        │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ Run migrations in the deploy       │ Code expects the new schema   │
│ pipeline, before the new code      │                               │
│ starts                             │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ Make changes backward compatible   │ Old and new code run side by  │
│ (expand, then contract)            │ side during deploys           │
├────────────────────────────────────┼───────────────────────────────┤
│ CREATE INDEX CONCURRENTLY on big   │ Avoids blocking writes;       │
│ tables                             │ cannot run inside a           │
│                                    │ transaction                   │
├────────────────────────────────────┼───────────────────────────────┤
│ Set lock_timeout in migrations     │ A blocked ALTER TABLE must    │
│                                    │ not stall all traffic         │
│                                    │ (chapter 9.16)                │
└────────────────────────────────────┴───────────────────────────────┘
```

### Seed data

- **Reference data** that the application needs (countries, roles, statuses) belongs in migrations, written so
  that rerunning is harmless: `INSERT ... ON CONFLICT DO NOTHING`.
- **Development and test data** (sample customers and products) belongs in a separate seed script, like the
  `INSERT`s at the end of [sql/13-api-schema.sql](sql/13-api-schema.sql). Never run it in production.

### Tools

```text
┌───────────────────────┬─────────────────────┬──────────────────────┐
│ Tool                  │ Migrations written  │ Notes                │
│                       │ in                  │                      │
╞═══════════════════════╪═════════════════════╪══════════════════════╡
│ node-pg-migrate       │ JS/TS or SQL        │ Small, pg-specific   │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Knex migrations       │ JS/TS               │ Up and down          │
│                       │                     │ functions            │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Prisma Migrate        │ Generated SQL from  │ Chapter 14           │
│                       │ schema.prisma       │                      │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Drizzle Kit           │ Generated SQL from  │ Chapter 14           │
│                       │ TS schema           │                      │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Flyway, Liquibase,    │ SQL                 │ Language-independent │
│ Sqitch, dbmate        │                     │                      │
└───────────────────────┴─────────────────────┴──────────────────────┘
```

---

## 13.18 Raw SQL, query builders and ORMs

🟡 **Important** — chapter 14 covers Prisma and Drizzle.

```text
┌────────────────┬───────────────┬──────────────┬────────────────────┐
│                │ Raw pg        │ Query        │ ORM (Prisma,       │
│                │               │ builder      │ Drizzle, TypeORM)  │
│                │               │ (Kysely,     │                    │
│                │               │ Knex)        │                    │
╞════════════════╪═══════════════╪══════════════╪════════════════════╡
│ You write      │ SQL strings   │ JS method    │ Models / schema;   │
│                │               │ chains       │ generated queries  │
├────────────────┼───────────────┼──────────────┼────────────────────┤
│ Type safety of │ Manual        │ Inferred     │ Generated /        │
│ results        │ interfaces    │ (Kysely)     │ inferred           │
├────────────────┼───────────────┼──────────────┼────────────────────┤
│ Full           │ Everything    │ Most; raw    │ Common cases; raw  │
│ PostgreSQL     │               │ escape hatch │ escape hatch       │
│ power          │               │              │                    │
├────────────────┼───────────────┼──────────────┼────────────────────┤
│ Injection      │ Your          │ Built in     │ Built in (except   │
│ safety         │ discipline    │              │ raw helpers)       │
│                │ ($n)          │              │                    │
├────────────────┼───────────────┼──────────────┼────────────────────┤
│ Migrations     │ Your tool     │ Knex: built  │ Built in           │
│                │               │ in           │                    │
├────────────────┼───────────────┼──────────────┼────────────────────┤
│ Performance    │ Few: you see  │ Few          │ N+1, over-fetching │
│ surprises      │ the SQL       │              │ if careless        │
├────────────────┼───────────────┼──────────────┼────────────────────┤
│ Learning curve │ SQL           │ SQL + API    │ ORM concepts       │
└────────────────┴───────────────┴──────────────┴────────────────────┘
```

Common combinations in real teams: an ORM for everyday CRUD plus raw SQL for reports, bulk work and locking; or a
type-safe query builder everywhere. Whatever you pick, everything from sections 13.4-13.13 still applies:
one pool, parameters, transactions on one connection, error codes.

---

## 13.19 Testing against a real database

🟡 **Important**

Mocking `pool.query` tests that you **called** SQL, not that the SQL **works**. Constraints, triggers, locking,
type conversion and the two bugs in this chapter can only be found against PostgreSQL.

The example uses Node's built-in test runner and `fetch`, with the app on a random port:

```ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';

let base = '';
let server: ReturnType<typeof app.listen>;

before(async () => {
  server = app.listen(0);                                     // random free port
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  await pool.end();                                           // or the test process never exits
});

test('search input is a value, never SQL', async () => {
  const attack = encodeURIComponent("x' OR '1'='1");
  const res = await (await fetch(`${base}/products?q=${attack}`)).json();
  assert.equal(res.items.length, 0);
});
```

```text
$ npm test
ok 1 - health check reports pool status
ok 2 - creates a product and rejects a duplicate SKU with 409
ok 3 - validation errors return 400 before touching the database
ok 4 - malformed or oversized JSON bodies are client errors, not 500
ok 5 - PATCH changes only the fields that were sent
ok 6 - keyset pagination returns every product exactly once
ok 7 - search input is a value, never SQL
ok 8 - placing an order is atomic
ok 9 - concurrent orders never oversell
# tests 9
# pass 9
# fail 0
```

### Isolating tests

```text
┌──────────────────────┬────────────────────────┬────────────────────┐
│ Strategy             │ How                    │ Trade-off          │
╞══════════════════════╪════════════════════════╪════════════════════╡
│ Recreate the         │ Load the schema script │ Simple; the        │
│ database before the  │ / run migrations       │ example does this  │
│ run                  │                        │                    │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Unique data per test │ sku: 'T-' + Date.now() │ Tests can share a  │
│                      │                        │ database           │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Transaction per      │ Pass the test's client │ Fast; cannot test  │
│ test, rolled back    │ into repositories      │ code that commits  │
│                      │                        │ itself             │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Template database    │ CREATE DATABASE test_x │ Fast fresh copy    │
│                      │ TEMPLATE app_template  │ per test file      │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Testcontainers       │ Start a disposable     │ Same version as    │
│                      │ PostgreSQL container   │ production; needs  │
│                      │ from the test          │ Docker             │
└──────────────────────┴────────────────────────┴────────────────────┘
```

In CI, run the same PostgreSQL major version as production (a `postgres:17` service container), apply migrations,
then run the tests.

---

## 13.20 Graceful shutdown and production checklist

🟡 **Important**

When Docker or Kubernetes stops a container it sends `SIGTERM`, waits (default 10 s / 30 s), then kills it. Shut
down in order: stop accepting connections, let in-flight requests finish, then close the pool.

```ts
// src/server.ts
const server = app.listen(config.PORT, () => {
  console.log(`shop-api listening on http://localhost:${config.PORT}`);
});

async function shutdown(signal: string) {
  console.log(`${signal} received: closing HTTP server, then the database pool`);
  server.close(async () => {          // stop accepting requests, finish in-flight ones
    await pool.end();                 // wait for checked-out clients, close all connections
    console.log('shutdown complete');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();   // hard limit
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));  // Docker / Kubernetes stop
process.on('SIGINT', () => void shutdown('SIGINT'));    // Ctrl+C
```

```text
shop-api listening on http://localhost:3013
SIGTERM received: closing HTTP server, then the database pool
shutdown complete
```

Without it, killed connections leave aborted transactions and "connection reset" errors in the database log;
with it, deploys are invisible to users.

### Production checklist

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Area          │ Check                                              │
╞═══════════════╪════════════════════════════════════════════════════╡
│ Connections   │ One pool per process; max x instances below        │
│               │ max_connections; PgBouncer when many instances     │
│               │ (12.14)                                            │
├───────────────┼────────────────────────────────────────────────────┤
│ Timeouts      │ connectionTimeoutMillis, statement_timeout,        │
│               │ idle_in_transaction_session_timeout set            │
├───────────────┼────────────────────────────────────────────────────┤
│ Security      │ Parameters everywhere; whitelists for identifiers; │
│               │ TLS with certificate verification                  │
├───────────────┼────────────────────────────────────────────────────┤
│ Credentials   │ From the environment or a secret manager;          │
│               │ least-privilege role (chapter 15), not a superuser │
├───────────────┼────────────────────────────────────────────────────┤
│ Errors        │ Mapped by SQLSTATE / constraint; no internals in   │
│               │ responses; 5xx logged with context                 │
├───────────────┼────────────────────────────────────────────────────┤
│ Types         │ int8, numeric and date parsing decided once in     │
│               │ db.ts                                              │
├───────────────┼────────────────────────────────────────────────────┤
│ Transactions  │ One client per transaction; short; no external     │
│               │ calls inside; retries for 40001/40P01              │
├───────────────┼────────────────────────────────────────────────────┤
│ Queries       │ No N+1; keyset pagination; LIMIT on every list;    │
│               │ indexes for every filter and sort                  │
├───────────────┼────────────────────────────────────────────────────┤
│ Observability │ application_name; slow-query log; pool stats in    │
│               │ health/metrics; pg_stat_statements                 │
├───────────────┼────────────────────────────────────────────────────┤
│ Operations    │ Migrations in the pipeline; graceful shutdown;     │
│               │ health check that touches the database             │
└───────────────┴────────────────────────────────────────────────────┘
```

---

## Common mistakes

```text
┌───────────────────────────┬─────────────────┬──────────────────────┐
│ Mistake                   │ Consequence     │ Fix                  │
╞═══════════════════════════╪═════════════════╪══════════════════════╡
│ Concatenating input into  │ SQL injection:  │ $1 parameters;       │
│ SQL (also via template    │ data leak,      │ whitelists for       │
│ literals)                 │ dropped tables  │ identifiers          │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ new Pool() or new         │ 15+ ms per      │ One pool per         │
│ Client() per request      │ request; too    │ process, created in  │
│                           │ many            │ db.ts                │
│                           │ connections     │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ pool.connect() without    │ Pool exhausted: │ try/finally;         │
│ release() in finally      │ "timeout        │ pool.query for       │
│                           │ exceeded when   │ single statements    │
│                           │ trying to       │                      │
│                           │ connect"        │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ No                        │ Requests hang   │ 1-5 s, mapped to 503 │
│ connectionTimeoutMillis   │ forever when    │                      │
│                           │ the pool is     │                      │
│                           │ empty           │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ BEGIN / COMMIT via        │ Statements on   │ withTransaction with │
│ pool.query                │ different       │ one client           │
│                           │ connections;    │                      │
│                           │ rows survive    │                      │
│                           │ ROLLBACK        │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Promise.all on one        │ No speed-up;    │ Sequential awaits or │
│ transaction client        │ confusing order │ set-based SQL        │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ No pool.on('error')       │ An idle         │ Add the listener     │
│ listener                  │ connection      │                      │
│                           │ error crashes   │                      │
│                           │ Node            │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Treating numeric as       │ Money rounding  │ Keep strings;        │
│ Number                    │ errors          │ compute in SQL or    │
│                           │                 │ with a decimal       │
│                           │                 │ library              │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Default date parser       │ Dates shift by  │ setTypeParser(DATE,  │
│                           │ a day outside   │ v => v)              │
│                           │ UTC             │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Sending detail / message  │ Leaks schema    │ Map to safe          │
│ of database errors to     │ and personal    │ messages; log the    │
│ clients                   │ data            │ original             │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Client errors (bad JSON)  │ False alarms;   │ Map express.json     │
│ answered with 500         │ hides real bugs │ errors to 400/413    │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ PATCH schema with         │ Untouched       │ Default-free field   │
│ defaults (.partial() of a │ fields reset    │ schema for updates   │
│ schema with .default())   │                 │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Mocking the database in   │ SQL,            │ Integration tests on │
│ all tests                 │ constraints and │ real PostgreSQL      │
│                           │ locking never   │                      │
│                           │ tested          │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Editing old migrations    │ Databases drift │ New migration for    │
│                           │ apart           │ every change         │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Calling APIs or sending   │ Long locks;     │ After COMMIT or via  │
│ email inside a            │ duplicates on   │ an outbox            │
│ transaction               │ retry           │                      │
├───────────────────────────┼─────────────────┼──────────────────────┤
│ Listening on a pooled     │ Lost            │ Dedicated Client     │
│ client                    │ notifications   │ with reconnect       │
└───────────────────────────┴─────────────────┴──────────────────────┘
```

---

## Best practices

1. **One `pg.Pool` per process**, configured once in `db.ts` with timeouts and `application_name`.
2. **Parameters for every value**; whitelists for identifiers and sort orders; escape `LIKE` wildcards.
3. **Validate input with a schema** (Zod) at the edge; let constraints be the final guard.
4. **Decide type conversion once**: int8, numeric, date.
5. **Transactions through one helper** that uses one client, rolls back, retries 40001/40P01 and always releases.
6. **Lock what you check** (`FOR UPDATE`, or a conditional `UPDATE ... WHERE stock >= $1`) and lock in a consistent order.
7. **Prefer set-based SQL** (`unnest`, `= ANY`, `jsonb_agg`) over loops of queries.
8. **Map errors by SQLSTATE and constraint name** in one function; never leak internals; 4xx for client mistakes.
9. **Keyset pagination** with a unique tie-breaker and `limit + 1`.
10. **Stream** big exports and imports with `COPY`.
11. **Migrations in version control**, applied automatically, never edited after release.
12. **Integration tests against real PostgreSQL**, including concurrency tests for anything that sells, books or
    reserves.
13. **Graceful shutdown**: close the server, then `pool.end()`.

---

## Key takeaways

- `pg.Client` is one connection; `pg.Pool` lends connections. Web servers use a pool, created once.
- `pool.query` for single statements; `pool.connect()` + `release()` in `finally` for transactions, COPY and
  session state.
- A leaked client exhausts the pool; `connectionTimeoutMillis` turns the hang into an error after 500 ms.
- `bigint` and `numeric` arrive as **strings**, `date` as a `Date` that shifts the day outside UTC: set parsers
  deliberately.
- Concatenated SQL returned every user and dropped a table; the parameterized query returned nothing. Parameters
  cannot carry a second statement (42601).
- Identifiers cannot be parameters: choose them from whitelists.
- `BEGIN` through `pool.query` kept 2 of 3 "rolled back" rows and left a session idle in transaction.
- `FOR UPDATE` in id order made 6 simultaneous orders for 2 units end exactly as `[201, 201, 409 x 4]`, stock 0.
- `DatabaseError.code` and `.constraint` drive one error mapper; constraint names give precise messages.
- Two real bugs: `.partial()` kept Zod defaults and reset fields on PATCH; JSON parse errors became 500. Tests
  now prevent both.
- `COPY ... TO STDOUT` streams CSV with back-pressure; `LISTEN` needs a dedicated client.
- Migrations are ordered, transactional, applied once (tracked in a table, guarded by an advisory lock).
- Test against a real database; shut down by closing the server, then the pool.

---

## Practical exercise

Use the example project and a freshly loaded [sql/13-api-schema.sql](sql/13-api-schema.sql).

1. **Cancel an order.** Add `POST /orders/:id/cancel`. Only `pending` or `paid` orders can be cancelled; the items go
   back into stock; the response is the updated order. Unknown order → 404; already cancelled or shipped → 409. Two
   simultaneous cancel requests for the same order must restock **once**. Write tests for all of it.
2. **Find the injection.** A colleague wrote this handler. List every problem and rewrite it:

   ```ts
   app.get('/products/search', async (req, res) => {
     const sort = req.query.sort || 'name';
     const sql = `SELECT * FROM products WHERE name ILIKE '%${req.query.q}%' ORDER BY ${sort} LIMIT ${req.query.limit}`;
     res.json((await pool.query(sql)).rows);
   });
   ```

3. **Explain a test.** Why does "concurrent orders never oversell" pass with `FOR UPDATE` but could fail without it,
   even though the code checks `p.stock < quantity`? What would stop overselling if the check were removed?
4. **Choose a type parser.** Your `invoices` table has `id bigint`, `amount numeric(12,2)`, `due_on date` and
   `created_at timestamptz`. What does each arrive as by default, and what would you configure?

<details>
<summary><strong>Show solutions</strong></summary>

**1.** The guard and the status change are **one** conditional `UPDATE`, so only one concurrent request can win;
the loser sees `rowCount = 0`.

```ts
// src/repositories/orders.ts (addition)
export async function cancelOrder(id: number) {
  return withTransaction(async (tx) => {
    // 1. The guard and the change in ONE statement: only one concurrent request can win.
    const { rowCount } = await tx.query(
      `UPDATE orders SET status = 'cancelled'
       WHERE id = $1 AND status IN ('pending', 'paid')`,
      [id],
    );
    if (rowCount === 0) {
      const { rows } = await tx.query('SELECT status FROM orders WHERE id = $1', [id]);
      if (!rows[0]) throw new HttpError(404, 'Order not found.');
      throw new HttpError(409, `Order is already ${rows[0].status}.`);
    }

    // 2. Lock the products in id order (same order as placeOrder: no deadlocks)...
    await tx.query(
      `SELECT p.id FROM products p
       JOIN order_items oi ON oi.product_id = p.id
       WHERE oi.order_id = $1
       ORDER BY p.id FOR UPDATE OF p`,
      [id],
    );
    // 3. ...and put the quantities back.
    await tx.query(
      `UPDATE products p SET stock = p.stock + oi.quantity
       FROM order_items oi
       WHERE oi.order_id = $1 AND p.id = oi.product_id`,
      [id],
    );
    return getOrder(id, tx);
  });
}

// src/app.ts
app.post('/orders/:id/cancel', async (req, res) => {
  res.json(await orders.cancelOrder(IdParam.parse(req.params.id)));
});
```

Tests:

```ts
test('cancel restores stock exactly once', async () => {
  const start = await stock(5);
  const order = await (await post('/orders', { customerId: 1, items: [{ productId: 5, quantity: 3 }] })).json();
  assert.equal(await stock(5), start - 3);
  const res = await post(`/orders/${order.id}/cancel`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'cancelled');
  assert.equal(await stock(5), start);
  const again = await post(`/orders/${order.id}/cancel`);
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error, 'Order is already cancelled.');
  assert.equal((await post('/orders/999999/cancel')).status, 404);
});

test('concurrent cancels restock once', async () => {
  const start = await stock(5);
  const order = await (await post('/orders', { customerId: 2, items: [{ productId: 5, quantity: 4 }, { productId: 2, quantity: 1 }] })).json();
  const statuses = (await Promise.all(Array.from({ length: 5 }, () => post(`/orders/${order.id}/cancel`))))
    .map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 409, 409, 409, 409]);
  assert.equal(await stock(5), start);
});
// helper: const stock = async (id: number) => (await pool.query('SELECT stock FROM products WHERE id = $1', [id])).rows[0].stock;
```

```text
# pass 2
# fail 0
```

Why it is safe: the second request's `UPDATE` waits for the first one's row lock on the order. When the first
commits, READ COMMITTED re-checks the `WHERE` on the new row version (chapter 9.11): the status is now
`cancelled`, so 0 rows match and the request gets 409. A "`SELECT status` first, then `UPDATE`" version would let
both requests see `pending` and restock twice.

**2.** Problems:

- `q` is concatenated: `'` breaks out of the string (injection); `%` and `_` act as wildcards. Verified: the search
  term `zzz%' UNION SELECT id, email, full_name, 0, 0, '{}', now(), now() FROM customers --` returned **every customer's
  email and name** as if they were products:

  ```text
  200 [{"id":2,"sku":"ben@example.com","name":"Ben Carter","price":"0",...},
       {"id":1,"sku":"asha@example.com","name":"Asha Rao","price":"0",...}]
  ```
- `sort` is concatenated: `ORDER BY` accepts any expression or subquery, for example
  `sort=(SELECT count(*) FROM customers)` ran without error. Attackers use this to extract data one bit at a time.
- `limit` is concatenated and unvalidated; when it is missing the SQL becomes `LIMIT undefined`, which fails with
  `42703 column "undefined" does not exist` (a 500 for a simple client mistake).
- `SELECT *` exposes every column, including ones added later.
- No error handling of bad input, and no maximum limit.

Rewritten:

```ts
const SearchQuery = z.object({
  q: z.string().trim().min(1).max(100),
  sort: z.enum(['name', 'price']).default('name'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const ORDER = { name: 'name ASC, id ASC', price: 'price ASC, id ASC' } as const;

app.get('/products/search', async (req, res) => {
  const { q, sort, limit } = SearchQuery.parse(req.query);
  const { rows } = await pool.query(
    `SELECT id, sku, name, price FROM products WHERE name ILIKE $1 ORDER BY ${ORDER[sort]} LIMIT $2`,
    ['%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%', limit],
  );
  res.json(rows);
});
```

```text
GET /products/search?q=o&sort=price&limit=2
200 [{"id":2,"sku":"MS-002","name":"Wireless Mouse","price":"24.50"},
     {"id":1,"sku":"KB-001","name":"Mechanical Keyboard","price":"89.99"}]
GET /products/search?q=o&sort=hack    400 Invalid option: expected one of "name"|"price"
GET /products/search?q=%25            200 []
```

**3.** Without a lock, all six transactions can run `SELECT stock` at the same moment, all read `2`, all pass the
check, and all decrement: READ COMMITTED does not prevent this **lost update** (chapter 9.14). `FOR UPDATE` makes
the second transaction wait until the first commits, and then it reads the new stock (`1`, then `0`). If the
application check were removed, the `CHECK (stock >= 0)` constraint `products_stock_non_negative` would reject the
third `UPDATE` (23514), mapped to 409 "Not enough stock." A single conditional `UPDATE products SET stock = stock - $2
WHERE id = $1 AND stock >= $2` is another correct design: the `UPDATE` locks the row itself, and `rowCount = 0` means
"not enough stock".

**4.**

```text
┌──────────────────┬────────────────┬────────────────────────────────┐
│ Column           │ Default in pg  │ Configure                      │
╞══════════════════╪════════════════╪════════════════════════════════╡
│ id bigint        │ string "123"   │ Number parser if ids stay      │
│                  │                │ below 2^53 (or keep string /   │
│                  │                │ BigInt)                        │
├──────────────────┼────────────────┼────────────────────────────────┤
│ amount           │ string         │ Keep the string; sum in SQL;   │
│ numeric(12,2)    │ "1999.90"      │ decimal library for JS math    │
├──────────────────┼────────────────┼────────────────────────────────┤
│ due_on date      │ Date at local  │ setTypeParser(DATE, v => v):   │
│                  │ midnight       │ 'YYYY-MM-DD'                   │
│                  │ (shifts)       │                                │
├──────────────────┼────────────────┼────────────────────────────────┤
│ created_at       │ Date (correct  │ Keep; JSON sends UTC ISO 8601  │
│ timestamptz      │ instant)       │                                │
└──────────────────┴────────────────┴────────────────────────────────┘
```

</details>

---

## Related files

- Previous: [12-Query-Optimization.md](12-Query-Optimization.md)
- Next: [14-ORM-and-Migrations.md](14-ORM-and-Migrations.md)
- Example project: [examples/13-express-pg/](examples/13-express-pg/) and schema [sql/13-api-schema.sql](sql/13-api-schema.sql)
- Exact decimals: [03-Data-Types.md § 3.4](03-Data-Types.md#34-exact-decimals-numeric)
- Named constraints and their errors: [05-Constraints-and-Relationships.md § 5.12](05-Constraints-and-Relationships.md#512-naming-constraints-and-handling-their-errors-in-nodejs)
- Lost updates, locks and the transaction helper: [09-Transactions.md § 9.14](09-Transactions.md#914-the-lost-update-problem-five-solutions), [§ 9.21](09-Transactions.md#921-transactions-in-nodejs-a-retry-safe-helper)
- JSON and arrays from Node.js: [10-JSON-and-JSONB.md § 10.18](10-JSON-and-JSONB.md#1018-json-arrays-and-nodejs)
- LISTEN / NOTIFY: [11-Functions-and-Triggers.md § 11.20](11-Functions-and-Triggers.md#1120-listen--notify-pushing-events-to-nodejs)
- N+1 and connection pooling: [12-Query-Optimization.md § 12.12](12-Query-Optimization.md#1212-the-n1-query-problem-measured), [§ 12.14](12-Query-Optimization.md#1214-connection-pooling)
- Roles and least privilege: [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)

**Sources**

- node-postgres documentation (connecting, queries, pooling, transactions, types) — <https://node-postgres.com/>
- node-postgres Pool API — <https://node-postgres.com/apis/pool>
- node-postgres data types — <https://node-postgres.com/features/types>
- PostgreSQL protocol: simple and extended query — <https://www.postgresql.org/docs/17/protocol-flow.html>
- PostgreSQL error codes (SQLSTATE) — <https://www.postgresql.org/docs/17/errcodes-appendix.html>
- COPY — <https://www.postgresql.org/docs/17/sql-copy.html>
- NOTIFY / LISTEN — <https://www.postgresql.org/docs/17/sql-notify.html>
- Client connection defaults (statement_timeout, idle_in_transaction_session_timeout) — <https://www.postgresql.org/docs/17/runtime-config-client.html>
- pg-copy-streams — <https://github.com/brianc/node-pg-copy-streams>
- Express 5 error handling — <https://expressjs.com/en/guide/error-handling.html>
- Zod documentation — <https://zod.dev/>
- OWASP SQL Injection Prevention Cheat Sheet — <https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html>
