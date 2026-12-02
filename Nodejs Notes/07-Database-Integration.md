# Chapter 7 — Database Integration

> **Goal:** connect Node.js to MongoDB and PostgreSQL correctly: connection pools, schemas, indexes, transactions, migrations,
> error handling and ORMs. One product repository is implemented three times (memory, MongoDB, PostgreSQL) and checked by
> one shared test suite.
>
> **Prerequisites:** [Chapter 5](05-Express-and-API-Development.md), whose service talks to a repository. SQL itself is
> covered in depth by the [PostgreSQL handbook](../postgreSQL/00-README.md); this chapter links to it instead of repeating it.
>
> **Code:** [examples/07-databases/](examples/07-databases/), with Mongoose 9.13.1, pg 8.23.1 and Prisma 7.10.1 pinned.
> `docker compose up -d` starts PostgreSQL 17 and a MongoDB 7 replica set; `sh run-all.sh` runs the demos and the tests.
> Outputs are from Node 26.14 against PostgreSQL 17.12 and MongoDB 7.0.6.

---

## Table of contents

- [7.1 How Node.js talks to a database](#71-how-nodejs-talks-to-a-database)
- [7.2 Connecting Node.js with MongoDB](#72-connecting-nodejs-with-mongodb)
- [7.3 Mongoose and schema design](#73-mongoose-and-schema-design)
- [7.4 MongoDB indexing](#74-mongodb-indexing)
- [7.5 MongoDB aggregation](#75-mongodb-aggregation)
- [7.6 Connecting Node.js with PostgreSQL: the pg library](#76-connecting-nodejs-with-postgresql-the-pg-library)
- [7.7 Connection pooling](#77-connection-pooling)
- [7.8 Transactions](#78-transactions)
- [7.9 Database migrations](#79-database-migrations)
- [7.10 ORM concepts and Prisma](#710-orm-concepts-and-prisma)
- [7.11 The repository contract: one interface, three databases](#711-the-repository-contract-one-interface-three-databases)
- [7.12 Database optimization](#712-database-optimization)
- [7.13 Handling database errors](#713-handling-database-errors)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 7.1 How Node.js talks to a database

### Introduction

A database driver opens **TCP connections** to the database server, sends queries over them, and turns responses into
JavaScript values. Everything is asynchronous network I/O ([section 3.3](03-NodeJS-Internals.md#33-non-blocking-io)): the
main thread is free while the database works.

### Why it matters

Three facts shape all database code in Node:

1. **Opening a connection is expensive** (TCP, TLS, authentication: milliseconds), so connections are kept in a **pool** and
   reused.
2. **One connection runs one query at a time.** Concurrency comes from several connections, not from `Promise.all` on one.
3. **The database is shared by every instance of your app.** Correctness under concurrency (two requests buying the last item)
   must be guaranteed by the database, not by JavaScript ([section 2.7](02-JavaScript-for-NodeJS.md#27-asyncawait), trap 4).

```mermaid
flowchart LR
    subgraph app["One Node.js process"]
        r1["request 1"] --> pool["Pool<br/>max 10 connections"]
        r2["request 2"] --> pool
        r3["request 3"] --> pool
        r4["request 4: waits for a free connection"] -.-> pool
    end
    pool --> c1["connection"] --> db[("Database server")]
    pool --> c2["connection"] --> db
    pool --> c3["connection"] --> db
```

### Comparison: MongoDB and PostgreSQL from Node

```text
┌──────────────┬─────────────────────────────┬───────────────────────┐
│ Aspect       │ MongoDB                     │ PostgreSQL            │
╞══════════════╪═════════════════════════════╪═══════════════════════╡
│ Data model   │ Documents (nested JSON)     │ Tables with relations │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Schema       │ Flexible; enforced by       │ Enforced by the       │
│              │ Mongoose or JSON Schema     │ database              │
│              │ validation                  │                       │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Driver       │ mongodb (official),         │ pg; Prisma, Drizzle,  │
│              │ Mongoose on top             │ Kysely on top         │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Joins        │ $lookup in aggregation;     │ Native, fast, central │
│              │ usually embed instead       │ to the model          │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Transactions │ Yes, on replica sets; meant │ Every statement;      │
│              │ to be rare                  │ meant to be used      │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Uniqueness   │ Unique indexes; no foreign  │ Constraints, foreign  │
│ and          │ keys                        │ keys                  │
│ relations    │                             │                       │
├──────────────┼─────────────────────────────┼───────────────────────┤
│ Typical fit  │ Content, catalogs, events,  │ Orders, payments,     │
│              │ flexible attributes         │ anything relational   │
└──────────────┴─────────────────────────────┴───────────────────────┘
```

Both work well with Node. Choose by your data's shape and consistency needs; the
[PostgreSQL handbook's comparison](../postgreSQL/01-PostgreSQL-Fundamentals.md) goes deeper.

---

## 7.2 Connecting Node.js with MongoDB

### Introduction

The official **`mongodb`** driver connects to MongoDB. **Mongoose** is an ODM (object document mapper) on top of it: schemas,
validation, casting, middleware and a model API. Most Node + MongoDB codebases use Mongoose, as this chapter does.

### Code example

```js
// file: src/mongo/connection.js
import mongoose from 'mongoose';

export async function connectMongo(url = process.env.MONGO_URL, { dbName } = {}) {
  mongoose.set('strictQuery', true);                   // unknown fields in filters are dropped, not passed to MongoDB
  mongoose.set('sanitizeFilter', true);                // { $ne: ... } inside user values is neutralized (chapter 6)
  const conn = await mongoose.createConnection(url, {
    dbName,
    maxPoolSize: 10,                                   // connections per process
    serverSelectionTimeoutMS: 5_000,                   // fail fast when the database is unreachable
    socketTimeoutMS: 30_000,
  }).asPromise();
  conn.on('disconnected', () => console.warn('mongo: disconnected'));
  conn.on('reconnected', () => console.warn('mongo: reconnected'));
  return conn;
}
```

Line by line:

- `createConnection` returns a connection object. (`mongoose.connect` sets up one global connection; `createConnection` is easier to
  test, since each test can have its own database.)
- **`maxPoolSize`** is the pool size per process (the driver's default is 100, often too many in total across instances).
- **`serverSelectionTimeoutMS`**: how long an operation waits for a usable server. The default is 30 s; a request that waits 30 s
  before failing is worse than a fast 503.
- **`strictQuery`** drops filter fields that are not in the schema.
- **`sanitizeFilter`** treats objects with `$` keys inside **values** as data, which blocks NoSQL injection
  ([section 6.12](06-Authentication-and-Security.md#612-sql-and-nosql-injection)). See the cost below.
- The connection events are worth logging: a replica set election shows up as `disconnected` then `reconnected`.

### Replica sets and transactions

MongoDB **transactions require a replica set**, even with one member. The [compose.yaml](examples/07-databases/compose.yaml)
starts `mongod --replSet rs0` and initializes it. A standalone server gives "Transaction numbers are only allowed on a replica set
member" at the first transaction. Production clusters (Atlas, or your own) are always replica sets.

### sanitizeFilter: protection with a cost

With `sanitizeFilter` on, **every operator your own code writes** must be marked as trusted, or Mongoose rejects it too. In Mongoose
9 the result is a `CastError`:

```text
CastError: Cast to Number failed for value "{ '$gte': 1000, '$lte': 1200 }" (type Object) at path "priceInCents"
```

That happened three times while writing this chapter: in the repository, in the order service, and in a demo. The fix is
`mongoose.trusted({ $gte: 1000 })` around operators you wrote yourself. `sanitizeFilter` is also **global** for the mongoose instance.

The trade-off: with `sanitizeFilter`, a forgotten validation cannot become an injection, but every query with operators needs
`trusted()`. Without it, you rely entirely on validating input types at the edge
([section 5.9](05-Express-and-API-Development.md#59-request-validation)). This project keeps it on, with a one-line `op()` helper.

---

## 7.3 Mongoose and schema design

### Introduction

MongoDB does not enforce a schema; **Mongoose does, in your application**. More important than the Mongoose API is **schema
design**: what to embed in one document, and what to reference across collections.

### Embed or reference?

```text
┌────────────────────────────────┬───────────────────────────────────┐
│ Embed (one document) when      │ Reference (separate collections)  │
│                                │ when                              │
╞════════════════════════════════╪═══════════════════════════════════╡
│ Data is read together, always  │ Data is read separately, or by    │
│                                │ itself                            │
├────────────────────────────────┼───────────────────────────────────┤
│ The child belongs to one       │ The child is shared (a product in │
│ parent                         │ many orders)                      │
├────────────────────────────────┼───────────────────────────────────┤
│ The number of children is      │ It grows without limit (comments, │
│ small and bounded              │ events)                           │
├────────────────────────────────┼───────────────────────────────────┤
│ The child must not change with │ You want one current value        │
│ the source (price paid)        │ (current price)                   │
└────────────────────────────────┴───────────────────────────────────┘
```

Two rules prevent most problems:

- **Documents have a 16 MB limit**, and large documents are slow to read and rewrite. Never embed an **unbounded** array: a product
  with every review ever written will eventually break.
- **Model for your queries.** In MongoDB you design documents around the reads you need, unlike relational normalization.

### Code example: models

```js
// file: src/mongo/models.js
import { Schema } from 'mongoose';

const productSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  nameLower: { type: String, required: true, select: false },       // for case-insensitive uniqueness
  priceInCents: { type: Number, required: true, min: 0, validate: Number.isInteger },
  category: { type: String, required: true, enum: ['books', 'games', 'music', 'electronics'] },
  stock: { type: Number, default: 0, min: 0 },
}, {
  timestamps: true,                                    // createdAt and updatedAt, maintained by Mongoose
  strict: 'throw',                                     // unknown fields are an error, not silently dropped
  optimisticConcurrency: true,                         // save() fails if someone else changed the document
});
productSchema.pre('validate', function () { if (this.name) this.nameLower = this.name.toLowerCase(); });
productSchema.index({ nameLower: 1 }, { unique: true });
// Equality first, then sort, then range (the "ESR" rule): serves "category X, sorted by price".
productSchema.index({ category: 1, priceInCents: 1, _id: 1 });
productSchema.index({ createdAt: -1, _id: -1 });

// An order embeds its items: they are always read with the order, never on their own,
// and must keep the price paid even if the product's price changes later.
const orderSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  items: {
    type: [{
      productId: { type: Schema.Types.ObjectId, required: true },
      name: { type: String, required: true },
      priceInCents: { type: Number, required: true },
      quantity: { type: Number, required: true, min: 1 },
    }],
    validate: [(items) => items.length > 0 && items.length <= 100, 'An order has 1 to 100 items'],
  },
  totalInCents: { type: Number, required: true },
  status: { type: String, enum: ['pending', 'paid', 'shipped', 'cancelled'], default: 'pending' },
}, { timestamps: true });
orderSchema.index({ userId: 1, createdAt: -1 });

export function registerModels(conn) {
  return {
    Product: conn.model('Product', productSchema),
    Order: conn.model('Order', orderSchema),
  };
}
```

Decisions in this schema:

- **Order items are embedded**, with a **snapshot** of name and price. The order must show what was paid, even if the product changes
  later; a test checks this. The array is limited to 100 items.
- **Users are referenced** by `userId`: users exist independently of orders.
- **`strict: 'throw'`** makes unknown fields an error instead of silently dropping them (the Mongoose default). The test creating a
  product with `isAdmin: true` gets an error: mass assignment is visible, not quietly ignored.
- **`nameLower`** with a unique index gives case-insensitive uniqueness. (A collation index is the alternative.)
- **`timestamps: true`** maintains `createdAt` and `updatedAt`.
- **`optimisticConcurrency: true`**: `save()` fails with a `VersionError` if the document changed since it was loaded. The test loads one
  product twice, saves one copy, and the stale copy's `save()` fails instead of silently overwriting the first change.

### lean(): when you only need data

A Mongoose **document** is a rich object with change tracking, getters and methods. For reads that only return data,
`lean()` returns plain objects:

```js
// file: demos/mongo-lean.mjs
import { seedMongo } from './mongo-seed.js';
const { conn, Product } = await seedMongo();

async function measure(label, run) {
  await run();                                                // warm up
  globalThis.gc?.();
  const heap0 = process.memoryUsage().heapUsed, t = performance.now();
  const rows = await run();
  const ms = performance.now() - t, mb = (process.memoryUsage().heapUsed - heap0) / 2 ** 20;
  console.log(label.padEnd(30), `${rows.length} rows  ${ms.toFixed(0).padStart(4)} ms  ~${mb.toFixed(0)} MB heap`, rows[0].constructor.name);
  return rows;
}
await measure('documents (default)', () => Product.find().limit(20_000));
await measure('lean()', () => Product.find().limit(20_000).lean());
await measure('lean() + projection', () => Product.find({}, { name: 1, priceInCents: 1 }).limit(20_000).lean());
await conn.close();
```

```text
$ node --expose-gc demos/mongo-lean.mjs
documents (default)            20000 rows   321 ms  ~75 MB heap model
lean()                         20000 rows   170 ms  ~39 MB heap Object
lean() + projection            20000 rows   120 ms  ~30 MB heap Object
```

About twice as fast with half the memory, and less again by selecting only needed fields. Use full documents when you call
`save()` or rely on document middleware; use `lean()` for API responses.

---

## 7.4 MongoDB indexing

### Introduction

An **index** is a sorted structure that lets the database find documents without reading the whole collection. Without one, a query
does a **collection scan** (COLLSCAN).

### How it works: reading explain()

The demo seeds 50,000 products and asks MongoDB how it ran each query:

```js
// file: demos/mongo-indexes.mjs
import mongoose from 'mongoose';
import { seedMongo } from './mongo-seed.js';
const { conn, Product } = await seedMongo();

async function explain(label, run) {
  const plan = await run().explain('executionStats');
  const stats = plan.executionStats;
  const stages = JSON.stringify(plan.queryPlanner.winningPlan).match(/"stage":"(\w+)"/g).map((s) => s.slice(9, -1));
  console.log(label.padEnd(38), `${stages.join(' <- ').padEnd(28)} examined ${String(stats.totalDocsExamined).padStart(6)} docs, returned ${stats.nReturned}`);
}
const query = { category: 'books', priceInCents: mongoose.trusted({ $gte: 1000, $lte: 1200 }) };   // see connection.js

await explain('category + price range, sorted by price', () => Product.find(query).sort({ priceInCents: 1 }).limit(20));
await explain('the same, no index usable', () => Product.find(query).sort({ priceInCents: 1 }).limit(20).hint({ $natural: 1 }));
await explain('stock < 1 (no index on stock)', () => Product.find({ stock: mongoose.trusted({ $lt: 1 }) }).limit(20));
await explain('sort by name (no index on name)', () => Product.find({}).sort({ name: 1 }).limit(20));
await explain('covered: only indexed fields', () => Product.find(query, { _id: 1, priceInCents: 1, category: 1 }).sort({ priceInCents: 1 }).limit(20));
console.log('indexes:', (await Product.listIndexes()).map((i) => JSON.stringify(i.key)).join(' '));
await conn.close();
```

```text
$ node demos/mongo-indexes.mjs
category + price range, sorted by price LIMIT <- PROJECTION_SIMPLE <- FETCH <- IXSCAN examined     20 docs, returned 20
the same, no index usable              PROJECTION_SIMPLE <- SORT <- COLLSCAN examined  50000 docs, returned 20
stock < 1 (no index on stock)          LIMIT <- PROJECTION_SIMPLE <- COLLSCAN examined    951 docs, returned 20
sort by name (no index on name)        PROJECTION_SIMPLE <- SORT <- COLLSCAN examined  50000 docs, returned 20
covered: only indexed fields           LIMIT <- PROJECTION_COVERED <- IXSCAN examined      0 docs, returned 20
indexes: {"_id":1} {"nameLower":1} {"category":1,"priceInCents":1,"_id":1} {"createdAt":-1,"_id":-1}
```

- **IXSCAN, 20 examined for 20 returned**: the index found exactly the right documents, already sorted.
- **COLLSCAN + SORT, 50,000 examined**: every document read and sorted in memory, to return 20. With more data, this gets slower in
  proportion, and in-memory sorts have a size limit.
- **"stock < 1" examined only 951** because it stopped after 20 matches. With fewer matches it would read everything.
- **Covered query, 0 documents examined**: everything needed was in the index.

The ratio **examined ÷ returned** is the number to watch. Close to 1 is good.

### The ESR rule for compound indexes

Order fields in a compound index as **E**quality, **S**ort, **R**ange: `{ category: 1, priceInCents: 1, _id: 1 }` serves "category =
books, price between 10 and 12, sorted by price". The `_id` at the end supports keyset pagination with a tie-breaker.

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Index type      │ Use                                              │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Single field,   │ Most queries                                     │
│ compound        │                                                  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Unique          │ Emails, slugs; enforced by the database, unlike  │
│                 │ a check in code                                  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Partial         │ Only some documents: { status: 'active' }        │
├─────────────────┼──────────────────────────────────────────────────┤
│ TTL             │ Delete documents automatically after a time      │
│                 │ (sessions, tokens)                               │
├─────────────────┼──────────────────────────────────────────────────┤
│ Text, Atlas     │ Full-text search                                 │
│ Search          │                                                  │
├─────────────────┼──────────────────────────────────────────────────┤
│ Multikey        │ Automatic for arrays: index on items.productId   │
└─────────────────┴──────────────────────────────────────────────────┘
```

Every index slows writes and uses memory. Index for real queries, then check with `explain()` or the database profiler.
**Create indexes in production deliberately** (`syncIndexes` in a deploy step), not with `autoIndex` on every application start.

---

## 7.5 MongoDB aggregation

### Introduction

The **aggregation pipeline** processes documents through **stages**: filter, reshape, group, join, sort. It is MongoDB's equivalent of
SQL's `WHERE`, `GROUP BY`, `JOIN` and window functions.

```js
// file: demos/mongo-aggregation.mjs
import { seedMongo } from './mongo-seed.js';
const { conn, Order } = await seedMongo();

// Revenue per month for 2026, paid orders only, plus the best-selling product of each month.
const report = await Order.aggregate([
  { $match: { status: 'paid', createdAt: { $gte: new Date('2026-01-01'), $lt: new Date('2027-01-01') } } },   // filter first: uses indexes
  { $unwind: '$items' },
  { $group: {
    _id: { month: { $month: '$createdAt' }, product: '$items.name' },
    units: { $sum: '$items.quantity' },
    revenue: { $sum: { $multiply: ['$items.priceInCents', '$items.quantity'] } },
  } },
  { $sort: { '_id.month': 1, units: -1 } },
  { $group: { _id: '$_id.month', revenue: { $sum: '$revenue' }, topProduct: { $first: '$_id.product' }, topUnits: { $first: '$units' } } },
  { $sort: { _id: 1 } },
  { $limit: 3 },
]);
console.table(report.map((r) => ({ month: r._id, revenue: (r.revenue / 100).toFixed(2), topProduct: r.topProduct, units: r.topUnits })));

// $lookup joins another collection: here, products of the first two orders.
const joined = await Order.aggregate([
  { $sort: { _id: 1 } }, { $limit: 2 },
  { $lookup: { from: 'products', localField: 'items.productId', foreignField: '_id', as: 'products',
    pipeline: [{ $project: { _id: 0, name: 1, stock: 1 } }] } },
  { $project: { _id: 0, total: '$totalInCents', products: 1 } },
]);
console.log(JSON.stringify(joined));

// $facet: one page of results and the total count, in one round trip.
const [page] = await Order.aggregate([
  { $match: { status: 'cancelled' } },
  { $facet: { rows: [{ $sort: { createdAt: -1 } }, { $limit: 2 }, { $project: { _id: 0, totalInCents: 1 } }], total: [{ $count: 'n' }] } },
]);
console.log('cancelled orders:', page.total[0].n, '| first page:', JSON.stringify(page.rows));
await conn.close();
```

```text
$ node demos/mongo-aggregation.mjs
┌─────────┬───────┬─────────────┬───────────────┬───────┐
│ (index) │ month │ revenue     │ topProduct    │ units │
├─────────┼───────┼─────────────┼───────────────┼───────┤
│ 0       │ 1     │ '123273.64' │ 'Product 348' │ 14    │
│ 1       │ 2     │ '307099.26' │ 'Product 25'  │ 28    │
│ 2       │ 3     │ '370002.96' │ 'Product 434' │ 42    │
└─────────┴───────┴─────────────┴───────────────┴───────┘
[{"products":[{"name":"Product 0","stock":0}],"total":0},{"products":[{"name":"Product 1","stock":1}],"total":74}]
cancelled orders: 2000 | first page: [{"totalInCents":12580},{"totalInCents":18500}]
```

```text
┌───────────┬────────────────────┬───────────────────────────────────┐
│ Stage     │ SQL equivalent     │ Here                              │
╞═══════════╪════════════════════╪═══════════════════════════════════╡
│ $match    │ WHERE              │ Paid orders in 2026; put it first │
│           │                    │ so indexes are used               │
├───────────┼────────────────────┼───────────────────────────────────┤
│ $unwind   │ Join to a child    │ One document per order item       │
│           │ table              │                                   │
├───────────┼────────────────────┼───────────────────────────────────┤
│ $group    │ GROUP BY with sums │ Revenue and units per month and   │
│           │                    │ product                           │
├───────────┼────────────────────┼───────────────────────────────────┤
│ $sort,    │ ORDER BY, LIMIT    │ Best seller first                 │
│ $limit    │                    │                                   │
├───────────┼────────────────────┼───────────────────────────────────┤
│ $lookup   │ LEFT JOIN          │ Product details for order items   │
├───────────┼────────────────────┼───────────────────────────────────┤
│ $facet    │ Several queries at │ A page and the total count in one │
│           │ once               │ call                              │
├───────────┼────────────────────┼───────────────────────────────────┤
│ $project  │ SELECT columns     │ Shape the output                  │
└───────────┴────────────────────┴───────────────────────────────────┘
```

- Pipelines pass **user input as values only**, never as stages or field names.
- `aggregate()` bypasses Mongoose casting and `sanitizeFilter`: validate inputs before they go into `$match`.
- A stage may use at most 100 MB of memory unless `allowDiskUse` is set (the default in recent versions). Large reports belong in a
  background job (chapter 8) or a reporting database.

---

## 7.6 Connecting Node.js with PostgreSQL: the pg library

### Introduction

**`pg`** (node-postgres) is the standard PostgreSQL driver for Node. Prisma, Drizzle, Kysely and Knex use it underneath, or a similar
one. The [PostgreSQL handbook, chapter 13](../postgreSQL/13-PostgreSQL-with-Node.js.md) covers it in depth; this section covers what
every Node developer must get right.

### The essentials

```js
// Always parameters for values: $1, $2 ... (chapter 6: SQL injection)
const { rows } = await pool.query('SELECT id, name FROM products WHERE category = $1 AND price_in_cents <= $2', [category, max]);

// rowCount for UPDATE and DELETE
const { rowCount } = await pool.query('DELETE FROM products WHERE id = $1', [id]);

// Arrays as parameters: one query instead of a loop
await pool.query('SELECT * FROM products WHERE id = ANY($1)', [[1, 2, 3]]);
```

### Types: what comes back

```text
┌───────────────────┬────────────┬───────────────────────────────────┐
│ PostgreSQL type   │ JavaScript │ Watch out                         │
│                   │ value      │                                   │
╞═══════════════════╪════════════╪═══════════════════════════════════╡
│ integer, real     │ number     │ Fine                              │
├───────────────────┼────────────┼───────────────────────────────────┤
│ bigint (int8),    │ string     │ Can exceed Number's safe range:   │
│ and count(*)      │            │ convert deliberately              │
├───────────────────┼────────────┼───────────────────────────────────┤
│ numeric           │ string     │ Exact decimal; do not convert     │
│                   │            │ money to float                    │
├───────────────────┼────────────┼───────────────────────────────────┤
│ timestamptz       │ Date       │ Microseconds are lost (see 7.11)  │
├───────────────────┼────────────┼───────────────────────────────────┤
│ jsonb             │ Object     │ Parsed automatically              │
├───────────────────┼────────────┼───────────────────────────────────┤
│ boolean           │ boolean    │ Fine                              │
├───────────────────┼────────────┼───────────────────────────────────┤
│ text[]            │ Array      │ Parsed automatically              │
└───────────────────┴────────────┴───────────────────────────────────┘
```

The repository converts `bigint` ids with a check ([products.repository.js](examples/07-databases/src/pg/products.repository.js)):

```js
const toId = (v) => { const n = Number(v); if (!Number.isSafeInteger(n)) throw new Error(`id ${v} is too large`); return n; };
```

`pg.types.setTypeParser` can change parsing globally, but a silent precision loss above 2⁵³ is worse than a string.

---

## 7.7 Connection pooling

### Introduction

A **pool** keeps a set of open connections and lends them out. `pool.query()` borrows one, runs the query, and returns it.
`pool.connect()` gives you a connection to keep (for transactions), which **you must release**.

### Code example: pool configuration

```js
// file: src/pg/pool.js
import pg from 'pg';

export function createPool(connectionString = process.env.DATABASE_URL, options = {}) {
  const pool = new pg.Pool({
    connectionString,
    max: 10,                              // connections in this process; all processes together must fit max_connections
    idleTimeoutMillis: 30_000,            // close connections idle this long
    connectionTimeoutMillis: 5_000,       // wait at most 5 s for a free connection, then fail
    statement_timeout: 10_000,            // the server cancels any query running longer (error 57014)
    idle_in_transaction_session_timeout: 30_000,   // ends a session that forgot to COMMIT
    application_name: 'shop-api',         // visible in pg_stat_activity
    ...options,
  });
  // A connection that dies while idle emits 'error' on the pool. Without a listener, the process crashes.
  pool.on('error', (err) => console.error('pg pool: idle client error', err.message));
  return pool;
}
```

```text
┌─────────────────────────────────────┬──────────┬───────────────────┐
│ Setting                             │ Here     │ Why               │
╞═════════════════════════════════════╪══════════╪═══════════════════╡
│ max                                 │ 10       │ Total across all  │
│                                     │          │ instances must    │
│                                     │          │ stay under the    │
│                                     │          │ server's          │
│                                     │          │ max_connections   │
├─────────────────────────────────────┼──────────┼───────────────────┤
│ connectionTimeoutMillis             │ 5 s      │ Fail when the     │
│                                     │          │ pool is           │
│                                     │          │ exhausted,        │
│                                     │          │ instead of        │
│                                     │          │ waiting forever   │
│                                     │          │ (default: 0 =     │
│                                     │          │ forever)          │
├─────────────────────────────────────┼──────────┼───────────────────┤
│ idleTimeoutMillis                   │ 30 s     │ Return unused     │
│                                     │          │ connections to    │
│                                     │          │ the server        │
├─────────────────────────────────────┼──────────┼───────────────────┤
│ statement_timeout                   │ 10 s     │ The server        │
│                                     │          │ cancels runaway   │
│                                     │          │ queries (error    │
│                                     │          │ 57014)            │
├─────────────────────────────────────┼──────────┼───────────────────┤
│ idle_in_transaction_session_timeout │ 30 s     │ Ends sessions     │
│                                     │          │ that forgot to    │
│                                     │          │ COMMIT, releasing │
│                                     │          │ their locks       │
├─────────────────────────────────────┼──────────┼───────────────────┤
│ application_name                    │ shop-api │ Identifies your   │
│                                     │          │ connections in    │
│                                     │          │ pg_stat_activity  │
├─────────────────────────────────────┼──────────┼───────────────────┤
│ pool.on('error')                    │ Logged   │ A dead idle       │
│                                     │          │ connection must   │
│                                     │          │ not crash the     │
│                                     │          │ process           │
└─────────────────────────────────────┴──────────┴───────────────────┘
```

### How pool size affects throughput

```js
// file: demos/pg-pool.mjs
// What pool size buys you: 50 requests, each running a 50 ms query.
import { createPool } from '../src/pg/pool.js';
import { seedPg } from './pg-seed.js';
const { pool: setup, url } = await seedPg('shop_pool_demo');
await setup.end();

for (const max of [1, 5, 10, 50]) {
  const pool = createPool(url, { max });
  await Promise.all(Array.from({ length: max }, () => pool.query('SELECT 1')));        // open the connections first
  const t = performance.now();
  await Promise.all(Array.from({ length: 50 }, () => pool.query('SELECT pg_sleep(0.05)')));
  console.log(`max ${String(max).padStart(2)}: 50 queries in ${Math.round(performance.now() - t)} ms, waiting at the peak: up to ${50 - max}`);
  await pool.end();
}
const pool = createPool(url);
const { rows } = await pool.query("SELECT setting AS max_connections FROM pg_settings WHERE name = 'max_connections'");
console.log('server max_connections:', rows[0].max_connections);
await pool.end();
```

```text
$ node demos/pg-pool.mjs
max  1: 50 queries in 2587 ms, waiting at the peak: up to 49
max  5: 50 queries in 517 ms, waiting at the peak: up to 45
max 10: 50 queries in 261 ms, waiting at the peak: up to 40
max 50: 50 queries in 56 ms, waiting at the peak: up to 0
server max_connections: 100
```

50 concurrent queries of 50 ms each: one connection serializes them (2.6 s), 50 connections run them together. So why not always 50?
Because **the database does the work**. These queries sleep; real queries use CPU and disk on the database server, and beyond a small
multiple of its CPU cores, more connections make everything slower. And with 10 instances, `max: 50` is 500 connections, five times
this server's limit.

Size the pool from the database side: decide how many connections the **database** can serve well, divide by the number of instances,
and let the rest wait in the pool queue, briefly. With many instances or serverless functions, put **PgBouncer** in between
([PostgreSQL chapter 15](../postgreSQL/15-Production-Database-Engineering.md)).

### Two pool failures, tested

**A connection that is never released.** The test takes both connections of a `max: 2` pool and never releases them; the next query
fails after the connection timeout:

```text
timeout exceeded when trying to connect
```

Without `connectionTimeoutMillis`, it would have waited forever, and so would every later request: the server would appear to hang
while its CPU is idle. Always release in `finally` ([transaction.js](#78-transactions)).

**A connection killed by the server** (a failover, a proxy timeout, `pg_terminate_backend`). An idle connection in the pool emits
`error` on the pool. The test kills one and checks that the process survives and the pool opens a new connection. Without the
`pool.on('error')` listener, that would be an uncaught `error` event, and the process would exit
([section 2.9](02-JavaScript-for-NodeJS.md#29-error-handling)).

---

## 7.8 Transactions

### Introduction

A **transaction** groups statements so that they all succeed or none do (**atomicity**), and controls what concurrent transactions
see (**isolation**). [PostgreSQL chapter 9](../postgreSQL/09-Transactions.md) explains isolation levels, MVCC and locks in depth.

### Why it matters

Placing an order changes stock **and** creates the order. If the server crashes in between, or the second step fails, the data must not
be half-changed.

### Code example: a transaction helper for pg

```js
// file: src/pg/transaction.js
const RETRYABLE = new Set(['40001', '40P01']);   // serialization failure, deadlock

// Runs fn(client) in a transaction. Commits if fn succeeds, rolls back if it throws,
// and retries the whole function when PostgreSQL asks for it.
export async function withTransaction(pool, fn, { isolation = 'READ COMMITTED', retries = 3 } = {}) {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});      // the connection may already be broken
      if (!RETRYABLE.has(err.code) || attempt > retries) throw err;
      await new Promise((r) => setTimeout(r, Math.random() * 20 * 2 ** attempt));   // jittered backoff
    } finally {
      client.release();                                    // always: a leaked client is lost to the pool for good
    }
  }
}
```

Line by line:

- **All statements of a transaction must use the same client.** `pool.query()` may pick a different connection each time, so a
  "transaction" made of `pool.query('BEGIN')`, `pool.query(...)`, `pool.query('COMMIT')` is not a transaction at all.
- **ROLLBACK on any error**, then rethrow. A connection returned to the pool in the middle of a failed transaction would poison the
  next user ("current transaction is aborted").
- **`release()` in `finally`**, always.
- **Retry** on `40001` (serialization failure) and `40P01` (deadlock). PostgreSQL raises them deliberately, to say "run this again".
  The whole function is retried, so it must not have side effects outside the database (no emails inside the transaction).

### Code example: placing an order

```js
// file: src/pg/orders.service.js
import { AppError } from '../db-errors.js';
import { withTransaction } from './transaction.js';

// The same operation as the MongoDB version: stock and order change together, or not at all.
export function createPgOrderService(pool) {
  return {
    async placeOrder(userId, items) {
      return withTransaction(pool, async (client) => {
        const lines = [];
        // Lock rows in a fixed order (by id): two orders for the same products cannot deadlock each other.
        for (const { productId, quantity } of [...items].sort((a, b) => a.productId - b.productId)) {
          const { rows } = await client.query(
            `UPDATE products SET stock = stock - $2 WHERE id = $1 AND stock >= $2
             RETURNING name, price_in_cents`, [productId, quantity]);
          if (rows.length === 0) throw new AppError(409, 'OUT_OF_STOCK', `Not enough stock for product ${productId}`);
          lines.push({ productId, name: rows[0].name, priceInCents: rows[0].price_in_cents, quantity });
        }
        const total = lines.reduce((sum, l) => sum + l.priceInCents * l.quantity, 0);
        const { rows: [order] } = await client.query(
          'INSERT INTO orders (user_id, total_in_cents) VALUES ($1, $2) RETURNING id, total_in_cents', [userId, total]);
        // One statement for all items: arrays as parameters, unnest() turns them into rows.
        await client.query(
          `INSERT INTO order_items (order_id, product_id, name, price_in_cents, quantity)
           SELECT $1, * FROM unnest($2::bigint[], $3::text[], $4::int[], $5::int[])`,
          [order.id, lines.map((l) => l.productId), lines.map((l) => l.name), lines.map((l) => l.priceInCents), lines.map((l) => l.quantity)]);
        return { id: Number(order.id), totalInCents: order.total_in_cents, items: lines };
      });
    },
  };
}
```

- **`UPDATE ... WHERE stock >= $2`** checks and changes in **one statement**. Reading the stock, checking in JavaScript, then updating
  would let two requests both see 1 left.
- **Rows are locked in a fixed order** (sorted by product id), so two orders for the same products cannot deadlock each other.
- **`unnest()`** inserts all items in one statement.

From the tests:

```text
┌────────────────────────────────────┬───────────────────────────────┐
│ Scenario                           │ Result                        │
╞════════════════════════════════════╪═══════════════════════════════╡
│ Second item out of stock           │ 409; the first item's stock   │
│                                    │ is unchanged                  │
├────────────────────────────────────┼───────────────────────────────┤
│ 20 concurrent buyers, 3 in stock   │ Exactly 3 orders; stock 0,    │
│                                    │ never negative                │
├────────────────────────────────────┼───────────────────────────────┤
│ 10 concurrent orders with items in │ All 10 succeed, no deadlock   │
│ opposite order                     │                               │
├────────────────────────────────────┼───────────────────────────────┤
│ 3 concurrent read-then-write       │ Counter = 3; retries happened │
│ updates, SERIALIZABLE              │                               │
└────────────────────────────────────┴───────────────────────────────┘
```

The same in MongoDB, where `conn.transaction()` commits, aborts, and retries transient errors:

```js
// file: src/mongo/orders.service.js
import mongoose from 'mongoose';
import { AppError } from '../db-errors.js';

// Places an order: checks and decrements stock for every item, then creates the order, in one transaction.
export function createMongoOrderService(conn, { Product, Order }) {
  return {
    async placeOrder(userId, items) {
      return conn.transaction(async (session) => {          // retries on transient errors, commits or aborts
        const lines = [];
        for (const { productId, quantity } of items) {
          // Check and change in ONE operation: the filter only matches if enough stock remains.
          const product = await Product.findOneAndUpdate(
            { _id: productId, stock: mongoose.trusted({ $gte: quantity }) },   // see products.repository.js
            { $inc: { stock: -quantity } },
            { returnDocument: 'after', session, projection: { name: 1, priceInCents: 1 } },
          ).lean();
          if (!product) throw new AppError(409, 'OUT_OF_STOCK', `Not enough stock for product ${productId}`);
          lines.push({ productId, name: product.name, priceInCents: product.priceInCents, quantity });
        }
        const totalInCents = lines.reduce((sum, l) => sum + l.priceInCents * l.quantity, 0);
        const [order] = await Order.create([{ userId, items: lines, totalInCents }], { session });
        return order.toObject();
      });
    },
  };
}
```

MongoDB passed the equivalent tests: 10 buyers for 3 items gave exactly 3 orders, and a failure on the second item rolled back the
first. In MongoDB, the single-document `findOneAndUpdate` with `stock: { $gte: quantity }` is already atomic. The transaction is needed
only because **several documents** change together. Many MongoDB designs avoid transactions by keeping data that changes together in
one document.

### When to use a transaction

```text
┌─────────────────────────────────────┬──────────────────────────────┐
│ Situation                           │ Needed?                      │
╞═════════════════════════════════════╪══════════════════════════════╡
│ One INSERT or UPDATE                │ No: a single statement is    │
│                                     │ atomic                       │
├─────────────────────────────────────┼──────────────────────────────┤
│ Check and change in one UPDATE ...  │ No                           │
│ WHERE                               │                              │
├─────────────────────────────────────┼──────────────────────────────┤
│ Several writes that must succeed    │ Yes                          │
│ together                            │                              │
├─────────────────────────────────────┼──────────────────────────────┤
│ Read, then write based on what you  │ Yes, with SELECT ... FOR     │
│ read                                │ UPDATE or SERIALIZABLE       │
├─────────────────────────────────────┼──────────────────────────────┤
│ A call to an external API (payment) │ Not inside it: keep          │
│                                     │ transactions short; see      │
│                                     │ chapter 8                    │
└─────────────────────────────────────┴──────────────────────────────┘
```

---

## 7.9 Database migrations

### Introduction

A **migration** is a versioned, ordered change to the database schema: create a table, add a column, add an index. Migrations live in
the repository, run in order, and each runs **exactly once** per database.

### Why it matters

Every environment (your laptop, CI, staging, production) must have the same schema, reached by the same steps. Changing production by
hand is how environments drift and deploys fail.

### Code example: a minimal migration runner

Real projects use a tool ([comparison below](#comparison-migration-tools)). This 50-line runner shows what those tools do:

```js
// file: src/pg/migrate.js
// A minimal migration runner: applies migrations/NNN-name.sql files in order, once each.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createPool } from './pool.js';

const DIR = path.join(import.meta.dirname, '../../migrations');
const LOCK_ID = 7_007;                     // any number shared by all instances of this app

export async function migrate(pool, { log = console.log } = {}) {
  const client = await pool.connect();
  try {
    // One runner at a time, even if several instances start together.
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((r) => r.name));
    const files = (await readdir(DIR)).filter((f) => /^\d{3}-[\w-]+\.sql$/.test(f)).sort();
    const applied = [];
    for (const file of files.filter((f) => !done.has(f))) {
      const sql = await readFile(path.join(DIR, file), 'utf8');
      await client.query('BEGIN');                      // each migration is all-or-nothing
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err.message}`, { cause: err });
      }
      applied.push(file);
      log(`applied ${file}`);
    }
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    client.release();
  }
}

if (import.meta.main) {
  const pool = createPool();
  try {
    const applied = await migrate(pool);
    console.log(applied.length ? `${applied.length} migration(s) applied` : 'database is up to date');
  } finally { await pool.end(); }
}
```

```text
$ node src/pg/migrate.js
applied 001-create-products.sql
applied 002-create-orders.sql
applied 003-millisecond-timestamps.sql
3 migration(s) applied

$ node src/pg/migrate.js
database is up to date
```

- **`schema_migrations`** records what has been applied.
- **Each migration runs in a transaction** with its record, so a failed migration leaves nothing half-done. (PostgreSQL can roll back
  DDL; MySQL cannot.)
- **An advisory lock** makes concurrent runs wait: when three containers start at once, only one migrates. The test starts two runners
  on an empty database at the same time; one applies all three migrations and the other none.

### Migrations are append-only

[Migration 003](examples/07-databases/migrations/003-millisecond-timestamps.sql) fixes a mistake in 001 (explained in
[section 7.11](#711-the-repository-contract-one-interface-three-databases)). It is a **new** file, not an edit of 001: 001 has already
run on every existing database, and editing it changes nothing there.

### Zero-downtime changes

During a deploy, old and new versions of your app run at the same time, against one database. Each migration must work with both:

```text
┌─────────────────┬──────────────────────────────────────────────────┐
│ Change          │ Safe way                                         │
╞═════════════════╪══════════════════════════════════════════════════╡
│ Add a column    │ Nullable, or with a default; old code ignores it │
├─────────────────┼──────────────────────────────────────────────────┤
│ Rename a column │ Add new, write both, backfill, switch reads,     │
│                 │ drop old: several deploys                        │
├─────────────────┼──────────────────────────────────────────────────┤
│ Drop a column   │ Stop using it in one deploy, drop it in a later  │
│                 │ one                                              │
├─────────────────┼──────────────────────────────────────────────────┤
│ Add NOT NULL    │ Add as nullable, backfill, then add the          │
│                 │ constraint                                       │
├─────────────────┼──────────────────────────────────────────────────┤
│ Add an index on │ CREATE INDEX CONCURRENTLY (outside a             │
│ a big table     │ transaction)                                     │
└─────────────────┴──────────────────────────────────────────────────┘
```

This is the **expand and contract** pattern. [PostgreSQL chapter 14](../postgreSQL/14-ORM-and-Migrations.md) has the details, including
locks taken by each kind of `ALTER TABLE`.

### Comparison: migration tools

```text
┌─────────────────┬────────────────────────┬─────────────────────────┐
│ Tool            │ Migrations written in  │ Notes                   │
╞═════════════════╪════════════════════════╪═════════════════════════╡
│ Prisma Migrate  │ Generated SQL from     │ Diff-based; edit the    │
│                 │ schema.prisma          │ SQL when needed         │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Drizzle Kit     │ Generated SQL from     │ Similar idea, lighter   │
│                 │ TypeScript schema      │                         │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ node-pg-migrate │ JavaScript or SQL      │ Explicit, pg only       │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Knex migrations │ JavaScript             │ With the Knex query     │
│                 │                        │ builder                 │
├─────────────────┼────────────────────────┼─────────────────────────┤
│ Mongoose /      │ Scripts                │ Schemaless: data        │
│ MongoDB         │ (migrate-mongo)        │ migrations, indexes     │
└─────────────────┴────────────────────────┴─────────────────────────┘
```

MongoDB has no schema migrations, but you still need **data migrations** (backfilling a field, splitting a collection) and index
changes, run the same controlled way.

---

## 7.10 ORM concepts and Prisma

### Introduction

An **ORM** (object-relational mapper) maps tables to objects and generates SQL from method calls. A **query builder** (Kysely, Knex)
generates SQL from a fluent API without the object model. **Raw SQL** with a driver gives full control.

### Comparison

```text
┌──────────┬─────────────┬──────────────────────┬────────────────────┐
│ Approach │ Examples    │ Strengths            │ Weaknesses         │
╞══════════╪═════════════╪══════════════════════╪════════════════════╡
│ Raw SQL  │ pg,         │ Full control, all    │ Manual mapping, no │
│          │ postgres.js │ features,            │ types by default   │
│          │             │ transparent          │                    │
├──────────┼─────────────┼──────────────────────┼────────────────────┤
│ Query    │ Kysely,     │ Composable, typed    │ Still need to know │
│ builder  │ Knex        │ (Kysely), close to   │ SQL well           │
│          │             │ SQL                  │                    │
├──────────┼─────────────┼──────────────────────┼────────────────────┤
│ ORM      │ Prisma,     │ Types, relations,    │ Hidden queries,    │
│          │ Drizzle,    │ productivity         │ N+1, edge cases    │
│          │ TypeORM,    │                      │ need raw SQL       │
│          │ Sequelize   │                      │                    │
├──────────┼─────────────┼──────────────────────┼────────────────────┤
│ ODM      │ Mongoose    │ Schemas and          │ Overhead (see      │
│          │             │ validation for       │ lean)              │
│          │             │ MongoDB              │                    │
└──────────┴─────────────┴──────────────────────┴────────────────────┘
```

Most teams mix them: an ORM for ordinary CRUD, raw SQL for reports and tricky queries. The PostgreSQL handbook builds the same app with
[Prisma and Drizzle](../postgreSQL/14-ORM-and-Migrations.md).

### Prisma 7

Prisma has a **schema file**, a **generated, typed client**, and (optionally) **Prisma Migrate**. Prisma 7 talks to the database through
a **driver adapter**, here `@prisma/adapter-pg`, which uses `pg` underneath.

```prisma
// file: prisma/schema.prisma
// Prisma models for the tables created by migrations/*.sql. Here the SQL migrations own the schema;
// Prisma only generates a typed client. (Alternatively, Prisma Migrate can own it. Pick one.)
generator client {
  provider             = "prisma-client"
  output               = "../src/generated/prisma"
  importFileExtension  = "ts"          // so that Node can run the generated TypeScript directly
  previewFeatures      = ["relationJoins"]
}

datasource db {
  provider = "postgresql"
}

model Product {
  id           BigInt      @id @default(autoincrement())
  name         String
  priceInCents Int         @map("price_in_cents")
  category     String
  stock        Int         @default(0)
  createdAt    DateTime    @default(now()) @map("created_at") @db.Timestamptz(3)
  orderItems   OrderItem[]

  @@map("products")
}

model Order {
  id           BigInt      @id @default(autoincrement())
  userId       BigInt      @map("user_id")
  totalInCents Int         @map("total_in_cents")
  status       String      @default("pending")
  createdAt    DateTime    @default(now()) @map("created_at") @db.Timestamptz(3)
  items        OrderItem[]

  @@map("orders")
}

model OrderItem {
  orderId      BigInt  @map("order_id")
  productId    BigInt  @map("product_id")
  name         String
  priceInCents Int     @map("price_in_cents")
  quantity     Int
  order        Order   @relation(fields: [orderId], references: [id], onDelete: Cascade)
  product      Product @relation(fields: [productId], references: [id])

  @@id([orderId, productId])
  @@map("order_items")
}
```

- `@map` and `@@map` connect camelCase fields to snake_case columns.
- Here, the **SQL migrations own the schema** and Prisma only generates the client. Using two migration tools on one database is a
  recipe for drift: choose one.
- `importFileExtension = "ts"` makes the generated TypeScript runnable by Node 26 and 24 directly, through type stripping
  ([section 1.6](01-NodeJS-Fundamentals.md#16-the-nodejs-runtime)). No build step was needed for this demo.
- `prisma generate` ran in an image with `openssl` installed (the CLI checks for it). The generated client then ran on the plain
  `node:24-bookworm-slim` image too: with a driver adapter there is no separate query engine binary at run time.

```ts
// file: demos/prisma-demo.ts      run: node demos/prisma-demo.ts   (after: npx prisma generate)
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.ts';
import { seedPg } from './pg-seed.js';

const { pool, url } = await seedPg('shop_prisma_demo');
await pool.end();

let queries = 0;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 5 }), log: [{ emit: 'event', level: 'query' }] });
prisma.$on('query', () => { queries++; });

// 1. Typed queries: select only what you need.
const cheap = await prisma.product.findMany({
  where: { category: 'books', priceInCents: { lte: 500 } },
  select: { id: true, name: true, priceInCents: true },
  orderBy: [{ priceInCents: 'asc' }, { id: 'asc' }],
  take: 3,
});
console.log('1. cheap books:', cheap);

// 2. Relations: orders with their items and product names. relationJoins makes this one SQL query.
queries = 0;
const orders = await prisma.order.findMany({
  take: 2, orderBy: { id: 'asc' },
  relationLoadStrategy: 'join',
  select: { id: true, items: { select: { quantity: true, product: { select: { name: true } } } } },
});
console.log('2. orders with items:', JSON.stringify(orders, (k, v) => (typeof v === 'bigint' ? Number(v) : v)), '| SQL queries:', queries);

// 3. An interactive transaction: the same "check and decrement stock" as the pg version.
async function placeOrder(userId: bigint, productId: bigint, quantity: number) {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.product.updateMany({ where: { id: productId, stock: { gte: quantity } }, data: { stock: { decrement: quantity } } });
    if (updated.count === 0) throw new Error('OUT_OF_STOCK');
    const product = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { name: true, priceInCents: true } });
    return tx.order.create({
      data: { userId, totalInCents: product.priceInCents * quantity, items: { create: [{ productId, name: product.name, priceInCents: product.priceInCents, quantity }] } },
      select: { id: true, totalInCents: true },
    });
  });
}
await prisma.product.update({ where: { id: 1n }, data: { stock: 2 } });
const results = await Promise.allSettled([1, 2, 3, 4, 5].map(() => placeOrder(9n, 1n, 1)));
console.log('3. five buyers, stock 2:', results.map((r) => (r.status === 'fulfilled' ? 'ok' : r.reason.message)).join(', '));

// 4. Errors have codes. P2002 = unique constraint, P2025 = record not found.
await prisma.product.create({ data: { name: 'product 1', priceInCents: 1, category: 'books' } })
  .catch((e) => console.log('4. duplicate:', e instanceof Prisma.PrismaClientKnownRequestError ? e.code : e.name));
await prisma.product.update({ where: { id: 999_999n }, data: { stock: 1 } }).catch((e) => console.log('   missing row:', e.code));

// 5. Raw SQL: the tagged template sends values as parameters; $queryRawUnsafe with concatenation does not.
const input = "x' OR '1'='1";
const safe = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM products WHERE name = ${input}`;
const unsafe = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM products WHERE name = '${input}'`);
console.log('5. $queryRaw:', Number(safe[0].n), 'rows | $queryRawUnsafe with concatenation:', Number(unsafe[0].n), 'rows');
await prisma.$disconnect();
```

```text
$ npx prisma generate && node demos/prisma-demo.ts
1. cheap books: [
  { id: 1624n, name: 'Product 1624', priceInCents: 88 },
  { id: 1084n, name: 'Product 1084', priceInCents: 108 },
  { id: 544n, name: 'Product 544', priceInCents: 128 }
]
2. orders with items: [{"id":1,"items":[{"quantity":1,"product":{"name":"Product 4"}},...]},...] | SQL queries: 1
3. five buyers, stock 2: ok, OUT_OF_STOCK, ok, OUT_OF_STOCK, OUT_OF_STOCK
4. duplicate: P2002
   missing row: P2025
5. $queryRaw: 0 rows | $queryRawUnsafe with concatenation: 2000 rows
```

What the output shows:

1. **`bigint` columns come back as JavaScript `BigInt`** (`1624n`). `JSON.stringify` throws on BigInt, so convert before responding.
2. **A nested read in one SQL query**, thanks to `relationLoadStrategy: 'join'`. Without it, Prisma runs one query per relation level.
3. **The same atomic pattern works in Prisma**: `updateMany` with a `where` on stock, inside `$transaction`. Exactly 2 of 5 buyers
   succeeded.
4. **Errors have stable codes**: `P2002` (unique), `P2025` (not found), `P2003` (foreign key). Map them like database codes.
5. **`$queryRaw` with a tagged template uses parameters**; `$queryRawUnsafe` with string concatenation returned **all 2000 rows** to the
   injection. The "Unsafe" in the name is accurate.

---

## 7.11 The repository contract: one interface, three databases

### Introduction

[Chapter 5](05-Express-and-API-Development.md#514-the-complete-application) promised that the in-memory repository could be replaced by
a real database without changing the service. Here it is, twice, and a single **contract test suite** checks that all three
implementations behave the same.

### Code example: MongoDB repository

```js
// file: src/mongo/products.repository.js
// The same interface as the in-memory repository of chapter 5, backed by MongoDB.
import mongoose from 'mongoose';

// sanitizeFilter (see connection.js) neutralizes every $operator, including our own.
// trusted() marks operators that this code wrote, as opposed to values that came from a user.
const op = (operators) => mongoose.trusted(operators);

const FIELDS = { createdAt: 'createdAt', priceInCents: 'priceInCents', name: 'name' };

const toProduct = (doc) => doc && ({
  id: String(doc._id), name: doc.name, priceInCents: doc.priceInCents, category: doc.category,
  stock: doc.stock, createdAt: doc.createdAt.toISOString(),
});
const toObjectId = (id) => (mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : null);

export function createMongoProductsRepository({ Product }) {
  return {
    async insert(data) {
      return toProduct(await Product.create(data));
    },
    async findById(id) {
      const _id = toObjectId(id);
      return _id ? toProduct(await Product.findById(_id).lean()) : null;   // lean: plain object, no document overhead
    },
    async findByName(name) {
      return toProduct(await Product.findOne({ nameLower: name.toLowerCase() }).lean());
    },
    async update(id, changes) {
      const _id = toObjectId(id);
      if (!_id) return null;
      const set = { ...changes, ...(changes.name && { nameLower: changes.name.toLowerCase() }) };
      return toProduct(await Product.findByIdAndUpdate(_id, { $set: set }, { returnDocument: 'after', runValidators: true }).lean());
    },
    async remove(id) {
      const _id = toObjectId(id);
      return _id ? (await Product.deleteOne({ _id })).deletedCount === 1 : false;
    },
    async list({ filters, sortField, direction, after, limit }) {
      const field = FIELDS[sortField];
      if (!field) throw new Error(`Cannot sort by ${sortField}`);
      const query = {};
      if (filters.category) query.category = filters.category;
      if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
        query.priceInCents = op({ ...(filters.minPrice !== undefined && { $gte: filters.minPrice }), ...(filters.maxPrice !== undefined && { $lte: filters.maxPrice }) });
      }
      if (filters.q) query.nameLower = op({ $regex: escapeRegex(filters.q.toLowerCase()) });
      if (after) {
        // Keyset: rows after (value, id) in the sort order.
        const cmp = direction === 1 ? '$gt' : '$lt';
        const value = field === 'createdAt' ? new Date(after.value) : after.value;
        query.$or = [{ [field]: op({ [cmp]: value }) }, { [field]: value, _id: op({ [cmp]: toObjectId(after.id) }) }];
      }
      const rows = await Product.find(query).sort({ [field]: direction, _id: direction }).limit(limit).lean();
      return rows.map(toProduct);
    },
  };
}

// User text inside a regular expression must be escaped, or ".*" and "(a+)+" become patterns (chapter 3: ReDoS).
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
```

### Code example: PostgreSQL repository

```js
// file: src/pg/products.repository.js
// The same interface as the in-memory repository of chapter 5, backed by PostgreSQL.
const COLUMNS = { createdAt: 'created_at', priceInCents: 'price_in_cents', name: 'name' };   // allow-list: never interpolate input

// bigint arrives from pg as a string (it can exceed Number's safe range). Convert only when it is safe.
const toId = (v) => { const n = Number(v); if (!Number.isSafeInteger(n)) throw new Error(`id ${v} is too large`); return n; };
const toProduct = (r) => (r ? {
  id: toId(r.id), name: r.name, priceInCents: r.price_in_cents, category: r.category, stock: r.stock,
  createdAt: r.created_at.toISOString(),
} : null);
const SELECT = 'SELECT id, name, price_in_cents, category, stock, created_at FROM products';

export function createPgProductsRepository(pool) {
  return {
    async insert({ name, priceInCents, category, stock = 0 }) {
      const { rows } = await pool.query(
        `INSERT INTO products (name, price_in_cents, category, stock) VALUES ($1, $2, $3, $4)
         RETURNING id, name, price_in_cents, category, stock, created_at`,
        [name, priceInCents, category, stock]);
      return toProduct(rows[0]);
    },
    async findById(id) {
      if (!Number.isSafeInteger(Number(id))) return null;
      return toProduct((await pool.query(`${SELECT} WHERE id = $1`, [id])).rows[0]);
    },
    async findByName(name) {
      return toProduct((await pool.query(`${SELECT} WHERE lower(name) = lower($1)`, [name])).rows[0]);
    },
    async update(id, changes) {
      const map = { name: 'name', priceInCents: 'price_in_cents', category: 'category', stock: 'stock' };
      const entries = Object.entries(changes).filter(([k]) => map[k]);
      if (entries.length === 0) return this.findById(id);
      const set = entries.map(([k], i) => `${map[k]} = $${i + 2}`).join(', ');      // names from the map, values as parameters
      const { rows } = await pool.query(
        `UPDATE products SET ${set} WHERE id = $1 RETURNING id, name, price_in_cents, category, stock, created_at`,
        [id, ...entries.map(([, v]) => v)]);
      return toProduct(rows[0]);
    },
    async remove(id) {
      return (await pool.query('DELETE FROM products WHERE id = $1', [id])).rowCount === 1;
    },
    async list({ filters, sortField, direction, after, limit }) {
      const column = COLUMNS[sortField];
      if (!column) throw new Error(`Cannot sort by ${sortField}`);
      const where = [], params = [];
      const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
      if (filters.category) add('category = ?', filters.category);
      if (filters.minPrice !== undefined) add('price_in_cents >= ?', filters.minPrice);
      if (filters.maxPrice !== undefined) add('price_in_cents <= ?', filters.maxPrice);
      if (filters.q) add("lower(name) LIKE '%' || ? || '%'", filters.q.toLowerCase().replace(/[\\%_]/g, '\\$&'));
      if (after) {
        // Row comparison: (a, b) > (x, y) means a > x OR (a = x AND b > y). One index on (column, id) serves it.
        params.push(after.value, after.id);
        where.push(`(${column}, id) ${direction === 1 ? '>' : '<'} ($${params.length - 1}, $${params.length})`);
      }
      params.push(limit);
      const dir = direction === 1 ? 'ASC' : 'DESC';
      const { rows } = await pool.query(
        `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${column} ${dir}, id ${dir} LIMIT $${params.length}`,
        params);
      return rows.map(toProduct);
    },
  };
}
```

Both:

- **Map rows to the same shape**: `{ id, name, priceInCents, category, stock, createdAt }` with an ISO date string. Database details
  (`_id`, `price_in_cents`, `nameLower`) never leave the repository.
- **Never put input into the query structure.** Sort fields come from an allow-list (`COLUMNS`, `FIELDS`); values are parameters or
  trusted operators.
- **Escape user text used inside patterns**: a search for `%` in SQL `LIKE`, or `.*` in a MongoDB regular expression, must find those
  characters literally. A test checks both. (In MongoDB an unescaped regex from users is also a ReDoS risk:
  [section 3.5](03-NodeJS-Internals.md#35-cpu-bound-vs-io-bound-operations).)
- **Keyset pagination** with `(value, id)`: in SQL a row comparison, in MongoDB an `$or` of two conditions. Both have a matching index.

### The contract test

```js
// file: test/contract.test.js
// One set of tests, three implementations: in memory (chapter 5), MongoDB and PostgreSQL.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createProductsRepository as createMemoryRepository } from '../../05-express/src/modules/products/products.repository.js';
import { createMongoProductsRepository } from '../src/mongo/products.repository.js';
import { createPgProductsRepository } from '../src/pg/products.repository.js';
import { freshMongo, freshPg } from './helpers.js';

const implementations = {
  memory: async () => ({ repo: createMemoryRepository(), drop: async () => {} }),
  mongodb: async () => { const db = await freshMongo(); return { repo: createMongoProductsRepository(db.models), drop: db.drop }; },
  postgresql: async () => { const db = await freshPg(); return { repo: createPgProductsRepository(db.pool), drop: db.drop }; },
};
const CATEGORIES = ['books', 'games', 'music', 'electronics'];

for (const [name, setup] of Object.entries(implementations)) {
  describe(`products repository: ${name}`, () => {
    let repo, drop;
    before(async () => { ({ repo, drop } = await setup()); });
    after(() => drop());

    test('insert returns the stored product, with an id and an ISO date', async () => {
      const p = await repo.insert({ name: 'Keyboard', priceInCents: 4999, category: 'electronics', stock: 3 });
      assert.equal(p.name, 'Keyboard');
      assert.equal(p.stock, 3);
      assert.ok(p.id !== undefined);
      assert.match(p.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.deepEqual(await repo.findById(p.id), p);
    });

    test('findByName ignores case; missing rows are null', async () => {
      assert.equal((await repo.findByName('KEYBOARD')).name, 'Keyboard');
      assert.equal(await repo.findByName('nothing'), null);
      assert.equal(await repo.findById(name === 'mongodb' ? '64b7f0c2a1b2c3d4e5f60718' : 999_999), null);
      assert.equal(await repo.findById('not-an-id'), null);
    });

    test('update changes only the given fields; remove deletes once', async () => {
      const p = await repo.insert({ name: 'Mouse', priceInCents: 1999, category: 'electronics', stock: 9 });
      const u = await repo.update(p.id, { priceInCents: 1499 });
      assert.deepEqual({ ...u }, { ...p, priceInCents: 1499 });
      assert.equal(await repo.remove(p.id), true);
      assert.equal(await repo.remove(p.id), false);
      assert.equal(await repo.update(p.id, { stock: 1 }), null);
    });

    test('keyset pages cover every row exactly once, in order, for each sort', async () => {
      for (let i = 0; i < 40; i++) {
        await repo.insert({ name: `Item ${String(i).padStart(2, '0')}`, priceInCents: (i % 5) * 100, category: CATEGORIES[i % 4] });
      }
      for (const [sortField, direction] of [['createdAt', -1], ['createdAt', 1], ['priceInCents', 1], ['priceInCents', -1], ['name', 1]]) {
        const seen = [];
        let after;
        for (;;) {
          const page = await repo.list({ filters: {}, sortField, direction, after, limit: 7 });
          seen.push(...page);
          if (page.length < 7) break;
          const last = page.at(-1);
          after = { value: last[sortField], id: last.id };
        }
        const ids = seen.map((p) => String(p.id));
        assert.equal(new Set(ids).size, ids.length, `${sortField} ${direction}: duplicates`);
        assert.equal(ids.length, 41, `${sortField} ${direction}: count`);         // 40 + Keyboard
        const values = seen.map((p) => p[sortField]);
        const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0) * direction);
        assert.deepEqual(values, sorted, `${sortField} ${direction}: order`);
      }
    });

    test('filters: category, price range, and text that looks like a pattern', async () => {
      const rows = await repo.list({ filters: { category: 'books', minPrice: 100, maxPrice: 300 }, sortField: 'priceInCents', direction: 1, limit: 100 });
      assert.ok(rows.length > 0);
      assert.ok(rows.every((r) => r.category === 'books' && r.priceInCents >= 100 && r.priceInCents <= 300));
      assert.equal((await repo.list({ filters: { q: 'item 1' }, sortField: 'name', direction: 1, limit: 100 })).length, 10);
      assert.equal((await repo.list({ filters: { q: '.*' }, sortField: 'name', direction: 1, limit: 100 })).length, 0);
      assert.equal((await repo.list({ filters: { q: '%' }, sortField: 'name', direction: 1, limit: 100 })).length, 0);
    });
  });
}
```

The same five tests run against the memory, MongoDB and PostgreSQL repositories: 15 tests from one file. Together with the MongoDB and
PostgreSQL tests, the project has 34 tests. Removing or breaking 27 safeguards one at a time (transaction rollback, client release,
retries, the advisory lock, the stock condition, lock ordering, escaping, the tie-breaker, error mappings, migration 003, and others)
made a test fail every time, after two tests were added for gaps that this check found: concurrent migration of an **empty** database,
and an idle connection killed by the server.

### What the contract test found

**1. Microseconds.** PostgreSQL `timestamptz` stores **microseconds**; JavaScript `Date` keeps **milliseconds**. The cursor of the last row
on a page had its `createdAt` cut to milliseconds, so the next page's `(created_at, id) > (cursor)` comparison was wrong for rows
created within the same millisecond:

```text
AssertionError [ERR_ASSERTION]: createdAt 1: duplicates
41 !== 47
```

Six rows appeared twice. The other sort fields were fine, and the memory and MongoDB implementations were fine (both store
milliseconds). The fix is [migration 003](examples/07-databases/migrations/003-millisecond-timestamps.sql): `timestamptz(3)`. The
alternative, sending the cursor value as a string with microseconds, also works, but every place that converts to `Date` would lose them
again.

**2. `undefined` instead of `null`.** `const toProduct = (r) => r && ({...})` returns `undefined` for a missing row. The memory version
returns `null`; callers comparing with `=== null` would break. The contract caught it.

**3. Ids are not portable.** MongoDB ids are ObjectId strings; the others are integers. The contract tests treat ids as opaque, which is
correct. But [chapter 5's](05-Express-and-API-Development.md#59-request-validation) route schema accepts only whole numbers, and its
cursor requires an integer id. Moving the API to MongoDB would need those two changes: **an id format is part of your API contract**, and
choosing it is a database decision.

---

## 7.12 Database optimization

### Introduction

Most API latency is database time. Optimizing it is mostly about **fewer round trips**, **less data**, and **using indexes**. The
[PostgreSQL handbook, chapter 12](../postgreSQL/12-Query-Optimization.md) covers `EXPLAIN ANALYZE` and query tuning in depth.

### The N+1 problem

Loading 100 orders, then the items of each order in a loop, is **1 + 100** queries:

```js
// file: demos/pg-n-plus-one.mjs
import { seedPg } from './pg-seed.js';
const { pool } = await seedPg();

// Count the round trips each approach makes.
let queries = 0;
const query = (...args) => { queries++; return pool.query(...args); };

async function run(label, load) {
  await load(); queries = 0;
  const t = performance.now();
  const orders = await load();
  console.log(label.padEnd(26), `${String(queries).padStart(3)} queries  ${(performance.now() - t).toFixed(1).padStart(6)} ms  orders ${orders.length}, items ${orders.reduce((n, o) => n + o.items.length, 0)}`);
}

// N+1: one query for the orders, then one per order for its items.
await run('N+1 (loop of queries)', async () => {
  const { rows: orders } = await query('SELECT id, user_id FROM orders ORDER BY id LIMIT 100');
  for (const o of orders) o.items = (await query('SELECT product_id, quantity FROM order_items WHERE order_id = $1', [o.id])).rows;
  return orders;
});

// Two queries: the orders, then all their items at once with = ANY($1).
await run('2 queries (= ANY)', async () => {
  const { rows: orders } = await query('SELECT id, user_id FROM orders ORDER BY id LIMIT 100');
  const { rows: items } = await query('SELECT order_id, product_id, quantity FROM order_items WHERE order_id = ANY($1)', [orders.map((o) => o.id)]);
  const byOrder = Map.groupBy(items, (i) => i.order_id);
  return orders.map((o) => ({ ...o, items: byOrder.get(o.id) ?? [] }));
});

// One query: the database builds the nested JSON.
await run('1 query (json_agg)', async () => {
  const { rows } = await query(`SELECT o.id, o.user_id,
      coalesce(json_agg(json_build_object('product_id', i.product_id, 'quantity', i.quantity)) FILTER (WHERE i.order_id IS NOT NULL), '[]') AS items
    FROM (SELECT id, user_id FROM orders ORDER BY id LIMIT 100) o LEFT JOIN order_items i ON i.order_id = o.id
    GROUP BY o.id, o.user_id ORDER BY o.id`);
  return rows;
});
await pool.end();
```

```text
$ node demos/pg-n-plus-one.mjs
N+1 (loop of queries)      101 queries    69.8 ms  orders 100, items 300
2 queries (= ANY)            2 queries     4.4 ms  orders 100, items 300
1 query (json_agg)           1 queries     3.4 ms  orders 100, items 300
```

Same data, **16 to 20 times faster**, and this database is on the same machine. Across a network, each round trip costs 0.5 to 2 ms
more, and N+1 gets far worse. ORMs create N+1 easily: Mongoose `populate` in a loop, Prisma relations without a join strategy, or lazy
loading in TypeORM. Count the queries per request in development (Prisma's query event, pg wrapper, or database logs).

### A checklist

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Problem               │ Fix                                        │
╞═══════════════════════╪════════════════════════════════════════════╡
│ N+1 queries           │ Batch with = ANY / $in, join, or a         │
│                       │ DataLoader                                 │
├───────────────────────┼────────────────────────────────────────────┤
│ SELECT * and full     │ Select needed columns; projection; lean()  │
│ documents             │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ Unbounded queries     │ Always LIMIT; keyset pagination (5.10)     │
├───────────────────────┼────────────────────────────────────────────┤
│ Missing index         │ explain(); index for real query patterns   │
│                       │ (ESR)                                      │
├───────────────────────┼────────────────────────────────────────────┤
│ Too many indexes      │ Each one slows every write; remove unused  │
│                       │ ones                                       │
├───────────────────────┼────────────────────────────────────────────┤
│ Large OFFSET          │ Keyset pagination                          │
├───────────────────────┼────────────────────────────────────────────┤
│ Rows inserted one by  │ Multi-row INSERT, unnest(), insertMany,    │
│ one                   │ bulkWrite                                  │
├───────────────────────┼────────────────────────────────────────────┤
│ Repeated identical    │ Cache (chapter 8), but measure first       │
│ reads                 │                                            │
├───────────────────────┼────────────────────────────────────────────┤
│ Long transactions     │ Keep them short; no network calls inside   │
├───────────────────────┼────────────────────────────────────────────┤
│ Pool too small or too │ Size from the database's capacity (7.7)    │
│ large                 │                                            │
└───────────────────────┴────────────────────────────────────────────┘
```

---

## 7.13 Handling database errors

### Introduction

Database errors fall into three groups, each with a different response:

```text
┌───────────┬───────────────────────────────────────┬────────────────┐
│ Group     │ Examples                              │ Response       │
╞═══════════╪═══════════════════════════════════════╪════════════════╡
│ Client    │ Duplicate key, foreign key, check     │ 4xx with a     │
│ caused    │ constraint, invalid value             │ clear code     │
├───────────┼───────────────────────────────────────┼────────────────┤
│ Temporary │ Serialization failure, deadlock,      │ Retry (if      │
│           │ timeout, unavailable, too many        │ safe) or 503   │
│           │ connections                           │                │
├───────────┼───────────────────────────────────────┼────────────────┤
│ Bug       │ Syntax error, missing column, unknown │ 500, log,      │
│           │ table                                 │ alert          │
└───────────┴───────────────────────────────────────┴────────────────┘
```

### Code example: one mapping for both databases

```js
// file: src/db-errors.js
// Turns database errors into HTTP-friendly errors. Unknown errors pass through unchanged (they become 500s).
export class AppError extends Error {
  constructor(status, code, message, { cause } = {}) {
    super(message, { cause });
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

const PG = {
  '23505': [409, 'ALREADY_EXISTS', 'A record with this value already exists'],
  '23503': [409, 'REFERENCE_MISSING', 'A referenced record does not exist or is still in use'],
  '23514': [422, 'CHECK_FAILED', 'A value is outside its allowed range'],
  '23502': [422, 'VALUE_REQUIRED', 'A required value is missing'],
  '22P02': [422, 'INVALID_VALUE', 'A value has the wrong format'],
  '40001': [503, 'RETRY', 'Conflict with another request, please retry'],
  '40P01': [503, 'RETRY', 'Conflict with another request, please retry'],
  '57014': [503, 'TIMEOUT', 'The database took too long'],
  '53300': [503, 'DB_BUSY', 'Too many database connections'],
};
const NETWORK = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN']);

export function mapDbError(err) {
  if (err instanceof AppError) return err;
  if (typeof err?.code === 'string' && PG[err.code]) {
    const [status, code, message] = PG[err.code];
    // err.constraint names what failed (for logs and for choosing a specific message), never err.detail for the client:
    // detail contains the actual values, for example someone else's email.
    return Object.assign(new AppError(status, code, message, { cause: err }), { constraint: err.constraint });
  }
  if (err?.code === 11000) {                              // MongoDB duplicate key
    return Object.assign(new AppError(409, 'ALREADY_EXISTS', 'A record with this value already exists', { cause: err }),
      { constraint: Object.keys(err.keyPattern ?? {}).join(',') });
  }
  if (err?.name === 'CastError') {                       // a value of the wrong type, such as { $ne: null } for a string
    return new AppError(422, 'INVALID_VALUE', `Invalid value for ${err.path}`, { cause: err });
  }
  if (err?.name === 'ValidationError' && err.errors) {      // Mongoose schema validation
    return new AppError(422, 'VALIDATION_FAILED', Object.values(err.errors).map((e) => e.message).join('; '), { cause: err });
  }
  if (err?.name === 'MongoServerSelectionError' || NETWORK.has(err?.code) || err?.message === 'timeout exceeded when trying to connect') {
    return new AppError(503, 'DB_UNAVAILABLE', 'The database is unavailable', { cause: err });
  }
  return err;
}
```

From the tests:

```text
┌───────────────────────┬─────────────────┬──────┬───────────────────┐
│ Error                 │ Database code   │ HTTP │ API code          │
╞═══════════════════════╪═════════════════╪══════╪═══════════════════╡
│ Duplicate product     │ 23505 / Mongo   │ 409  │ ALREADY_EXISTS    │
│ name                  │ 11000           │      │                   │
├───────────────────────┼─────────────────┼──────┼───────────────────┤
│ Negative stock        │ 23514           │ 422  │ CHECK_FAILED      │
├───────────────────────┼─────────────────┼──────┼───────────────────┤
│ Item for a missing    │ 23503           │ 409  │ REFERENCE_MISSING │
│ product               │                 │      │                   │
├───────────────────────┼─────────────────┼──────┼───────────────────┤
│ 'abc' where an int is │ 22P02           │ 422  │ INVALID_VALUE     │
│ expected              │                 │      │                   │
├───────────────────────┼─────────────────┼──────┼───────────────────┤
│ { $ne: null } where a │ Mongoose        │ 422  │ INVALID_VALUE     │
│ string is expected    │ CastError       │      │                   │
├───────────────────────┼─────────────────┼──────┼───────────────────┤
│ Mongoose validation   │ ValidationError │ 422  │ VALIDATION_FAILED │
│ failure               │                 │      │                   │
├───────────────────────┼─────────────────┼──────┼───────────────────┤
│ Query cancelled by    │ 57014           │ 503  │ TIMEOUT           │
│ statement_timeout     │                 │      │                   │
├───────────────────────┼─────────────────┼──────┼───────────────────┤
│ Pool exhausted        │ (pg timeout     │ 503  │ DB_UNAVAILABLE    │
│                       │ message)        │      │                   │
├───────────────────────┼─────────────────┼──────┼───────────────────┤
│ Database unreachable  │ ECONNREFUSED    │ 503  │ DB_UNAVAILABLE    │
└───────────────────────┴─────────────────┴──────┴───────────────────┘
```

- **Map by code**, never by message text; messages change between versions and languages.
- **`err.constraint`** says which rule failed (`products_name_key`): use it to choose a specific message ("name already taken") and for
  logs.
- **Never send `err.detail` to the client.** For a unique violation it contains the conflicting value: for an email column, another
  user's email. The test checks that the product name does not appear in the message.
- **Validate before the database** for good error messages (chapter 5), and keep **constraints in the database** for correctness. The
  duplicate-name check in chapter 5's service can race; the unique index cannot.
- Unknown errors pass through unchanged, and become a 500 with full logging in the error handler
  ([section 5.7](05-Express-and-API-Development.md#57-error-handling-middleware)).

---

## Best practices

1. **One pool per process**, created at startup, closed at shutdown. Size it from the database's capacity, not the app's.
2. **Set timeouts everywhere**: connection, statement, idle in transaction, server selection.
3. **Listen for pool errors.**
4. **Release clients in `finally`**; use a transaction helper rather than hand-written BEGIN/COMMIT.
5. **Make check-and-change one statement**; use transactions for multi-row changes; lock in a consistent order.
6. **Retry only what the database says is retryable**, and keep side effects out of retried functions.
7. **Migrations in the repository**, append-only, one tool, run once with a lock, compatible with the previous app version.
8. **Embed bounded, owned data; reference shared or unbounded data** (MongoDB).
9. **Index for actual queries**; check with explain; watch examined ÷ returned.
10. **Avoid N+1**; select only what you need; use `lean()` for reads in Mongoose.
11. **Map database errors by code**; never return `detail` or raw messages to clients.
12. **Keep database specifics inside repositories**, and test implementations against one contract.

---

## Common mistakes

```text
┌───────────────────────────┬───────────────────┬────────────────────┐
│ Mistake                   │ Result            │ Fix                │
╞═══════════════════════════╪═══════════════════╪════════════════════╡
│ New pool or connection    │ Slow, connection  │ One pool per       │
│ per request               │ storms            │ process            │
├───────────────────────────┼───────────────────┼────────────────────┤
│ pool.query('BEGIN') then  │ Not a transaction │ One client for the │
│ pool.query(...)           │                   │ transaction        │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Forgetting                │ Pool exhausted,   │ finally, or a      │
│ client.release()          │ app hangs         │ helper             │
├───────────────────────────┼───────────────────┼────────────────────┤
│ No                        │ Requests wait     │ Set it             │
│ connectionTimeoutMillis   │ forever           │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ No pool.on('error')       │ Crash on a        │ Listen and log     │
│                           │ dropped           │                    │
│                           │ connection        │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Pool max x instances >    │ Connection errors │ Size from the      │
│ max_connections           │ under load        │ server; PgBouncer  │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Read, check in JS, then   │ Overselling       │ UPDATE ... WHERE   │
│ update                    │                   │ stock >= n         │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Network calls inside a    │ Long locks,       │ Do them before or  │
│ transaction               │ blocked rows      │ after              │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Editing an applied        │ Environments      │ New migration      │
│ migration                 │ differ            │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Two migration tools on    │ Drift             │ Choose one         │
│ one database              │                   │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ bigint converted to       │ Wrong ids above   │ Check, or keep     │
│ Number blindly            │ 2^53              │ strings            │
├───────────────────────────┼───────────────────┼────────────────────┤
│ JS Date as a keyset       │ Duplicated or     │ timestamptz(3) or  │
│ cursor on timestamptz     │ skipped rows      │ string cursors     │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Unbounded embedded arrays │ 16 MB limit, slow │ Reference instead  │
│                           │ writes            │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Mongoose documents for    │ 2x slower, 2x     │ lean()             │
│ read-only lists           │ memory            │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Own operators with        │ CastError         │ mongoose.trusted() │
│ sanitizeFilter            │                   │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Unescaped user text in    │ Wrong results,    │ Escape             │
│ $regex or LIKE            │ ReDoS             │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Mongo transactions on a   │ Error at first    │ Replica set        │
│ standalone server         │ transaction       │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ $queryRawUnsafe with      │ SQL injection     │ Tagged $queryRaw   │
│ concatenation             │                   │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ Returning err.detail      │ Leaks other       │ Map by code        │
│                           │ users' data       │                    │
├───────────────────────────┼───────────────────┼────────────────────┤
│ autoIndex in production   │ Index builds at   │ Build indexes in a │
│                           │ every start       │ deploy step        │
└───────────────────────────┴───────────────────┴────────────────────┘
```

---

## Key takeaways

- A **pool** shares a few connections among all requests. Its size is limited by the **database**, not by Node.
- **Timeouts and pool error handling** turn database trouble into fast errors instead of hangs and crashes.
- **Correctness under concurrency** belongs in the database: atomic conditional updates, transactions, constraints, locks in a fixed
  order.
- **MongoDB**: design documents for your reads; embed bounded owned data; transactions need a replica set; `lean()` for reads; indexes
  by ESR.
- **PostgreSQL**: parameters always; one client per transaction; bigint arrives as a string; timestamps have microseconds.
- **Migrations** are versioned, append-only, locked, and compatible with the running version.
- **ORMs** add types and productivity, and also hide queries: watch for N+1, and use their safe raw-SQL forms.
- **A contract test** run against every implementation found three real differences that no single-implementation test would have.
- **Map database errors by code** into 4xx, 503 or 500, without leaking details.

---

## Practical exercises

**1. Design the documents.** A product has reviews (unlimited), variants (up to 20: size and color) and a seller (shared by many
products). For each, embed or reference? Which indexes would you create for "the newest reviews of a product, 20 per page"?

<details>
<summary>Solution</summary>

Variants: embed (bounded, owned, always shown with the product). Seller: reference by id, maybe with an embedded snapshot of the name for
lists. Reviews: separate collection with `productId`, since they are unbounded; keep `reviewCount` and `averageRating` on the product,
updated when a review is added. Index: `{ productId: 1, createdAt: -1, _id: -1 }` for keyset pagination.

</details>

**2. Find the bugs.**

```js
async function transfer(fromId, toId, amount) {
  await pool.query('BEGIN');
  const { rows } = await pool.query('SELECT balance FROM accounts WHERE id = $1', [fromId]);
  if (rows[0].balance < amount) throw new Error('insufficient funds');
  await pool.query(`UPDATE accounts SET balance = balance - ${amount} WHERE id = ${fromId}`);
  await pool.query('UPDATE accounts SET balance = balance + $1 WHERE id = $2', [amount, toId]);
  await pool.query('COMMIT');
}
```

<details>
<summary>Solution</summary>

1. `pool.query` uses any free connection: BEGIN, the updates and COMMIT can run on different connections, so there is no transaction.
2. On "insufficient funds" there is no ROLLBACK; with a single client, it would go back to the pool inside an open transaction.
3. Read, then check in JavaScript, then update: two concurrent transfers can both pass the check. Use
   `UPDATE ... SET balance = balance - $1 WHERE id = $2 AND balance >= $1` and check `rowCount`, or `SELECT ... FOR UPDATE`.
4. String interpolation in the first UPDATE: SQL injection, and `amount` may be a float.
5. Two transfers A→B and B→A at once can deadlock: update both accounts in id order.
6. `rows[0]` is undefined for a missing account: crash instead of 404.

Use `withTransaction`, a conditional update, parameters and a fixed lock order.

</details>

**3. Add a migration.** Add a `sku` column to products: required, unique, and filled for existing rows from `'SKU-' || id`. Write it so
that the currently deployed app version (which does not know about `sku`) keeps working.

<details>
<summary>Solution</summary>

`004-add-sku.sql`:

```sql
ALTER TABLE products ADD COLUMN sku text;
UPDATE products SET sku = 'SKU-' || id WHERE sku IS NULL;
CREATE UNIQUE INDEX products_sku_key ON products (sku);
```

Do **not** add `NOT NULL` yet: the old app inserts products without a sku. Deploy the app version that sets `sku` on insert, then
`005`: backfill any new nulls and `ALTER COLUMN sku SET NOT NULL`. On a large table, build the index with `CONCURRENTLY` in a separate
migration that does not run inside a transaction.

</details>

**4. Count your queries.** Wrap the Prisma client (or `pool.query`) in your current project to count queries per request, using
AsyncLocalStorage ([section 4.14](04-Core-Modules.md#414-asynclocalstorage-request-context)) for the request id. Log requests with more
than 10 queries. Which endpoint is the worst?

**5. Run chapter 5's API on PostgreSQL.** In `examples/05-express/src/app.js`, pass `createPgProductsRepository(pool)` as the repository.
Which chapter 5 tests fail, and why?

<details>
<summary>Hint</summary>

Start from the three differences the contract test found in [section 7.11](#711-the-repository-contract-one-interface-three-databases)
(ids, `null`, timestamps), then predict which chapter 5 tests depend on them before running anything. Two more things to check: whether
the error handler turns a unique-index violation into a 409 (it needs `mapDbError`), and whether each test starts with an empty table.

</details>

**6. Measure pool sizing.** Change `demos/pg-pool.mjs` to run a CPU-heavy query (for example `SELECT count(*) FROM generate_series(1,
3000000)`) instead of `pg_sleep`. At what pool size does total time stop improving? Compare with the number of CPU cores Docker gives
the database.

<details>
<summary>Solution</summary>

Time improves until the pool size reaches roughly the database's CPU cores, then stays flat or gets worse, because the queries compete
for the same CPUs. Sleeping queries scale with connections; working queries scale with the database's resources. Size real pools for real
work.

</details>

---

## Related files

- Previous: [06-Authentication-and-Security.md](06-Authentication-and-Security.md)
- [00-README.md](00-README.md): roadmap
- [examples/07-databases/](examples/07-databases/): repositories, services, migrations, demos and tests
- Next: [08-Advanced-Backend-Concepts.md](08-Advanced-Backend-Concepts.md): queues, BullMQ, Redis caching, WebSockets, SSE, idempotency, retries
- PostgreSQL handbook: [transactions](../postgreSQL/09-Transactions.md), [query optimization](../postgreSQL/12-Query-Optimization.md),
  [Node.js](../postgreSQL/13-PostgreSQL-with-Node.js.md), [ORMs and migrations](../postgreSQL/14-ORM-and-Migrations.md)

## Sources

- [Mongoose 9 documentation](https://mongoosejs.com/docs/) and [MongoDB manual](https://www.mongodb.com/docs/manual/): data modeling,
  indexes (ESR), aggregation, transactions
- [node-postgres documentation](https://node-postgres.com/): pooling, transactions, types
- [PostgreSQL 17 documentation: error codes](https://www.postgresql.org/docs/17/errcodes-appendix.html)
- [Prisma 7 documentation](https://www.prisma.io/docs): driver adapters, transactions, raw queries, error codes
