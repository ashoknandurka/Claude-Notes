# Chapter 13 — Backend Architecture and Design Patterns

> **Goal:** organize a Node.js backend so it stays easy to change as it grows: how to split it into layers and modules, which classic
> design patterns earn their place in JavaScript (and which do not), and when one deployable application should become several.
>
> **Prerequisites:** [chapter 5](05-Express-and-API-Development.md) (Express and middleware), [chapter 7](07-Database-Integration.md)
> (repositories and transactions), [chapter 8](08-Advanced-Backend-Concepts.md) (events and microservices) and
> [section 10.11](10-Testing-and-Code-Quality.md#1011-clean-code-and-solid-principles) (SOLID). Those chapters introduced several of these
> patterns where they were needed; this one names them, puts them together in one application and measures the trade-offs.
>
> **Code:** [examples/13-architecture/](examples/13-architecture/), a checkout as a **modular monolith**: four modules, two storage back
> ends (in-memory and SQLite through Node's built-in `node:sqlite`), and every pattern in this chapter. Express 5.3.0 and Zod 4.6.7 are
> pinned. `sh run-all.sh` runs 44 tests, the architecture check, five demos and a command-line client, with no database server to start.
> Results are identical on Node 24 and 26.

---

## Table of contents

- [13.1 Architecture: what it is for](#131-architecture-what-it-is-for)
- [13.2 MVC architecture](#132-mvc-architecture)
- [13.3 Layered architecture](#133-layered-architecture)
- [13.4 The repository pattern](#134-the-repository-pattern)
- [13.5 The service layer pattern](#135-the-service-layer-pattern)
- [13.6 Dependency injection](#136-dependency-injection)
- [13.7 The factory pattern](#137-the-factory-pattern)
- [13.8 The singleton pattern](#138-the-singleton-pattern)
- [13.9 The strategy pattern](#139-the-strategy-pattern)
- [13.10 The observer pattern](#1310-the-observer-pattern)
- [13.11 The middleware pattern](#1311-the-middleware-pattern)
- [13.12 Monolith vs microservices](#1312-monolith-vs-microservices)
- [13.13 Designing maintainable and scalable backends](#1313-designing-maintainable-and-scalable-backends)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 13.1 Architecture: what it is for

### Introduction

**Architecture** is the set of decisions that are expensive to change later: how the code is divided, which parts may depend on which,
where data lives, and what runs as a separate process. **Design patterns** are named, reusable solutions to problems that come up
again and again inside that structure.

### Why it matters

Most backend code is changed far more often than it is written. Good structure makes the common changes local: a new shipping method
touches one file, a new database touches the repositories, a new client (a CLI, a queue worker) reuses the business logic unchanged.
Poor structure makes every change touch everything, and every test need a database and an HTTP server.

### The example application

```mermaid
flowchart TB
    subgraph edge["Entry points"]
        HTTP["HTTP: app.js + orders.controller.js"]
        CLI["CLI: scripts/place-order.js"]
    end
    ROOT["composition-root.js<br/>creates and wires everything"]
    subgraph orders["orders module"]
        SVC["orders.service.js<br/>use cases"]
        DOM["order.js, shipping.js<br/>pure domain rules"]
        OREPO["orders.repository.js"]
    end
    subgraph catalog["catalog module"]
        CAPI["index.js: public API"]
        CREPO["catalog.repository.js"]
    end
    PAY["payments module<br/>gateway factory"]
    NOTE["notifications module<br/>event subscriber"]
    DB[("memory or SQLite")]
    HTTP --> ROOT
    CLI --> ROOT
    ROOT --> SVC
    SVC --> DOM
    SVC --> OREPO
    SVC --> CAPI
    SVC --> PAY
    SVC -- "order.placed event" --> NOTE
    CAPI --> CREPO
    OREPO --> DB
    CREPO --> DB
```

```text
13-architecture/
├── src/
│   ├── server.js               HTTP entry point
│   ├── app.js                  Express app, error-to-status mapping
│   ├── composition-root.js     dependency injection: wires everything
│   ├── seed.js                 demo products
│   ├── shared/                 errors, database + transactions,
│   │                           event bus, pipeline (middleware)
│   └── modules/
│       ├── catalog/            index.js (public API), repository
│       ├── orders/             order.js, shipping.js (domain),
│       │                       service, repository, controller,
│       │                       schemas, index.js
│       ├── payments/           gateway factory: fake, http
│       └── notifications/      subscribes to order events
├── scripts/                    place-order.js (CLI),
│                               check-architecture.js
├── test/                       44 tests, 6 files
├── demos/                      five measured demos
└── bad/                        deliberate boundary violations
```

**Organize by feature, then by layer.** The top-level folders are business capabilities (`catalog`, `orders`), not technical kinds
(`controllers/`, `services/`, `models/`). A change to ordering stays inside `modules/orders/`; a folder per technical kind spreads every
feature across the whole tree.

---

## 13.2 MVC architecture

### Introduction

**Model-View-Controller** splits a request into three roles:

- The **model** holds data and business rules.
- The **view** turns data into what the user sees.
- The **controller** receives input, calls the model, and picks the view.

It comes from desktop GUIs and became the default for server-rendered web frameworks (Rails, Django, Laravel, Express with templates).

### Why it matters

MVC is the first separation most developers learn, and the reason "thin controllers" is good advice. In a JSON API, the view is not a
template but a **presenter**: the function that decides which fields, in which format, the client receives.

### Code example: controller and view

[src/modules/orders/orders.controller.js](examples/13-architecture/src/modules/orders/orders.controller.js):

```js
// file: src/modules/orders/orders.controller.js
// The controller (the C in MVC): translates HTTP to a service call and the result back to HTTP. No business rules.
import express from 'express';

// The "view" of an API: what clients see, decoupled from how the order is stored.
export const presentOrder = (o) => ({
  id: o.id,
  status: o.status,
  lines: o.lines.map((l) => ({ productId: l.productId, name: l.name, quantity: l.quantity, unitPrice: l.unitPriceCents / 100 })),
  shipping: { method: o.shippingMethod, price: o.shippingCents / 100 },
  total: o.totalCents / 100,
  createdAt: o.createdAt,
});

export function createOrdersRouter({ placeOrder, getOrder }) {
  const router = express.Router();
  router.post('/', async (req, res) => {
    const order = await placeOrder({ ...req.body, customerId: req.customerId });
    res.status(201).location(`/orders/${order.id}`).json(presentOrder(order));
  });
  router.get('/:id', async (req, res) => {
    res.json(presentOrder(await getOrder({ orderId: req.params.id, customerId: req.customerId })));
  });
  return router;
}
```

- **The controller does three things**: read the request, call one use case, write the response. No `if` about business rules.
- **`presentOrder` is the view.** Money is stored as integer cents (chapter 7) and presented in dollars. Internal fields such as
  `customerId` and `paymentId` are not part of the response, and the API test checks that (`body.customerId === undefined`).
  Because the view is separate, the storage format can change without breaking clients.
- **Errors are not handled here.** The service throws business errors with codes; one table in [src/app.js](examples/13-architecture/src/app.js)
  maps them to HTTP statuses (`out_of_stock` → 409, `payment_failed` → 402).

### Where MVC falls short

In plain MVC, "model" covers both business rules and database access, which grows into **fat models** (Active Record classes with
hundreds of methods) or, when people avoid that, **fat controllers** full of business logic. Backends therefore split the model further:
the next sections separate **domain rules**, **use cases (services)** and **data access (repositories)**.

---

## 13.3 Layered architecture

### Introduction

A **layered architecture** arranges code in layers, each depending only on the layers below it.

### Why it matters

The dependency rule is what makes a change local. If the domain rules depend on nothing, they can be tested in microseconds and reused by
any entry point. If only the repository knows SQL, changing the database means changing one layer.

### How it works

```text
┌────────────────┬──────────────────────┬───────────────┬────────────┐
│ Layer          │ In the example       │ Knows about   │ Must not   │
│                │                      │               │ know about │
╞════════════════╪══════════════════════╪═══════════════╪════════════╡
│ Presentation   │ app.js,              │ HTTP, the     │ SQL, how   │
│                │ orders.controller.js │ service API   │ stock is   │
│                │                      │               │ reserved   │
├────────────────┼──────────────────────┼───────────────┼────────────┤
│ Application    │ orders.service.js    │ Use-case      │ req, res,  │
│ (service)      │                      │ steps,        │ status     │
│                │                      │ repositories, │ codes, SQL │
│                │                      │ other         │            │
│                │                      │ modules'      │            │
│                │                      │ APIs, events  │            │
├────────────────┼──────────────────────┼───────────────┼────────────┤
│ Domain         │ order.js,            │ Business      │ Everything │
│                │ shipping.js          │ rules only    │ else: no   │
│                │                      │               │ I/O, no    │
│                │                      │               │ clock, no  │
│                │                      │               │ packages   │
├────────────────┼──────────────────────┼───────────────┼────────────┤
│ Infrastructure │ the two              │ Databases,    │ Business   │
│                │ *.repository.js      │ HTTP clients  │ rules      │
│                │ files, database.js,  │               │            │
│                │ payments             │               │            │
└────────────────┴──────────────────────┴───────────────┴────────────┘
```

The domain file has **no I/O at all**. [src/modules/orders/order.js](examples/13-architecture/src/modules/orders/order.js):

```js
// file: src/modules/orders/order.js
// The domain model: pure business rules. No database, no HTTP, no clock, no randomness: everything comes in as arguments.
import { DomainError } from '../../shared/errors.js';

export const MAX_QUANTITY = 20;

export function priceOrder({ lines, products, shippingMethod, strategies }) {
  const strategy = strategies[shippingMethod];
  if (!strategy) throw new DomainError('unknown_shipping_method', `Unknown shipping method: ${shippingMethod}`);
  if (lines.length === 0) throw new DomainError('empty_order', 'An order needs at least one line');

  const priced = lines.map(({ productId, quantity }) => {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      throw new DomainError('invalid_quantity', `Quantity must be 1 to ${MAX_QUANTITY}`, { productId });
    }
    const p = products.get(productId);
    return { productId, name: p.name, quantity, unitPriceCents: p.priceCents, weightGrams: p.weightGrams * quantity };
  });
  const subtotalCents = priced.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
  const weightGrams = priced.reduce((sum, l) => sum + l.weightGrams, 0);
  const shippingCents = strategy.cost({ subtotalCents, weightGrams });
  return {
    lines: priced.map(({ weightGrams: _w, ...line }) => line),
    shippingMethod,
    subtotalCents,
    shippingCents,
    totalCents: subtotalCents + shippingCents,
  };
}

// Which status changes are allowed. Everything else is a bug or an attack.
const transitions = { pending_payment: ['paid', 'payment_failed'], paid: [], payment_failed: [] };

export function changeStatus(order, to) {
  if (!transitions[order.status].includes(to)) {
    throw new DomainError('invalid_transition', `Cannot change an order from ${order.status} to ${to}`);
  }
  return { ...order, status: to };
}
```

Everything it needs (the products, the shipping strategies) comes in as arguments. The five domain tests need no setup, no fakes and
no database ([test/domain.test.js](examples/13-architecture/test/domain.test.js)).

### Comparison: layered, hexagonal, clean

```text
┌───────────┬─────────────────────────┬──────────────┬───────────────┐
│ Style     │ Core idea               │ Dependencies │ Cost          │
│           │                         │ point        │               │
╞═══════════╪═════════════════════════╪══════════════╪═══════════════╡
│ Layered   │ Presentation,           │ Down the     │ Lowest; the   │
│ (n-tier)  │ application, domain,    │ stack        │ usual         │
│           │ infrastructure          │              │ starting      │
│           │                         │              │ point         │
├───────────┼─────────────────────────┼──────────────┼───────────────┤
│ Hexagonal │ The application defines │ Inwards, to  │ Interfaces    │
│ (ports    │ ports (interfaces);     │ the          │ for every     │
│ and       │ adapters implement them │ application  │ external      │
│ adapters) │ for HTTP, SQL, queues   │              │ system        │
├───────────┼─────────────────────────┼──────────────┼───────────────┤
│ Clean /   │ Concentric rings:       │ Inwards      │ Most          │
│ onion     │ entities, use cases,    │ only;        │ ceremony;     │
│           │ adapters, frameworks    │ frameworks   │ mappers       │
│           │                         │ at the edge  │ between rings │
└───────────┴─────────────────────────┴──────────────┴───────────────┘
```

The three agree on the essential rule: **business logic does not depend on frameworks or databases**. This example is layered, with the
hexagonal idea where it pays: the repository and the payment gateway are ports with two implementations each. In JavaScript, a port
is just an agreed object shape plus a contract test; there is no `interface` keyword to write (TypeScript can describe it,
[chapter 11](11-TypeScript-with-NodeJS.md)).

---

## 13.4 The repository pattern

### Introduction

A **repository** is an object that looks like a collection of domain objects (`findByIds`, `save`) and hides how they are stored.
[Section 7.11](07-Database-Integration.md#711-the-repository-contract-one-interface-three-databases) built one repository on three databases and a
contract test that runs against all of them.

### Why it matters

The rest of the code says what it needs ("take two keyboards from stock"), not how (`UPDATE … WHERE stock >= ?`). That keeps SQL in one
place, lets tests use a fast in-memory version, and makes a database change a change to one layer.

### Code example

[src/modules/catalog/catalog.repository.js](examples/13-architecture/src/modules/catalog/catalog.repository.js):

```js
// file: src/modules/catalog/catalog.repository.js
// The repository pattern: the only code in the catalog module that knows how products are stored.
// Both implementations pass the same contract test (test/repository.contract.test.js).

export function createMemoryProductRepository({ state }) {
  const copy = (p) => (p ? { ...p } : null);
  return {
    async add(product) { state.products.set(product.id, { ...product }); },
    async findByIds(ids) { return ids.map((id) => copy(state.products.get(id))).filter(Boolean); },
    async decrementStock(id, quantity) {
      const p = state.products.get(id);
      if (!p || p.stock < quantity) return false;
      p.stock -= quantity;
      return true;
    },
    async incrementStock(id, quantity) {
      const p = state.products.get(id);
      if (p) p.stock += quantity;
    },
  };
}

export function createSqliteProductRepository({ db }) {
  const insert = db.prepare('INSERT INTO products (id, name, price_cents, weight_grams, stock) VALUES (?, ?, ?, ?, ?)');
  const byId = db.prepare('SELECT * FROM products WHERE id = ?');
  // One statement checks and changes stock, so two buyers cannot both take the last item.
  const take = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
  const give = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
  const toProduct = (r) => ({ id: r.id, name: r.name, priceCents: r.price_cents, weightGrams: r.weight_grams, stock: r.stock });
  return {
    async add(p) { insert.run(p.id, p.name, p.priceCents, p.weightGrams, p.stock); },
    async findByIds(ids) { return ids.map((id) => byId.get(id)).filter(Boolean).map(toProduct); },
    async decrementStock(id, quantity) { return take.run(quantity, id, quantity).changes === 1; },
    async incrementStock(id, quantity) { give.run(quantity, id); },
  };
}
```

- **Domain-shaped methods**, not generic CRUD. `decrementStock` returns `false` instead of letting stock go negative; in SQL, the check
  and the change are **one statement**, so two buyers cannot both take the last item.
- **Copies out.** The memory version returns copies; otherwise a caller could change stored data by changing a returned object. The
  contract test checks this for both back ends.
- **One contract test for both** ([test/repository.contract.test.js](examples/13-architecture/test/repository.contract.test.js)): the
  same five tests run against memory and SQLite, including a rolled-back transaction.

### When not to use it

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Situation             │ Better choice                              │
╞═══════════════════════╪════════════════════════════════════════════╡
│ A small CRUD service  │ Query directly from the service, or use    │
│ with one database,    │ the ORM's API: a repository adds a layer   │
│ forever               │ with nothing behind it                     │
├───────────────────────┼────────────────────────────────────────────┤
│ Complex reporting     │ A separate read model or query module; do  │
│ queries               │ not force reports through domain-shaped    │
│                       │ methods                                    │
├───────────────────────┼────────────────────────────────────────────┤
│ An ORM that already   │ Wrap it only where you want to keep the    │
│ is a repository       │ ORM out of business code or tests          │
│ (Prisma, Mongoose     │                                            │
│ models)               │                                            │
└───────────────────────┴────────────────────────────────────────────┘
```

---

## 13.5 The service layer pattern

### Introduction

The **service layer** (also called the application layer or use cases) holds one method per thing the business does: `placeOrder`,
`getOrder`, `refundOrder`. Each method coordinates the domain rules, repositories, other modules and events, and defines the
**transaction boundary**.

### Why it matters

Without it, use-case logic ends up in controllers, where only HTTP can reach it. With it, the same use case serves HTTP, a CLI, a queue
worker and tests. In the example, [scripts/place-order.js](examples/13-architecture/scripts/place-order.js) places orders from the command
line with the same validation, rules and events:

```text
$ node scripts/place-order.js alice kb-1:1 cable-1:2 --shipping express
placeOrder: start
mail to alice: Order 31b72670-adff-4057-b69d-4f669d1e0f94 confirmed, total 129.96 USD
placeOrder: ok
paid: 31b72670  subtotal 11597  shipping 1399  total 12996
```

### Code example

[src/modules/orders/orders.service.js](examples/13-architecture/src/modules/orders/orders.service.js):

```js
// file: src/modules/orders/orders.service.js
// The service layer: one use case per method, written as the business steps. It coordinates the domain model,
// repositories, other modules and events, and knows nothing about HTTP (no req, no res, no status codes).
import { DomainError } from '../../shared/errors.js';
import { changeStatus, priceOrder } from './order.js';
import { shippingStrategies } from './shipping.js';

export function createOrdersService({ db, orders, catalog, payments, events, clock, ids, strategies = shippingStrategies }) {
  return {
    async placeOrder({ customerId, lines, shippingMethod, paymentToken }) {
      // 1. Price and reserve stock atomically: the order exists only if the stock was taken.
      const order = await db.transaction(async () => {
        const products = await catalog.getProducts(lines.map((l) => l.productId));
        const priced = priceOrder({ lines, products, shippingMethod, strategies });
        await catalog.reserve(lines);
        const created = { id: ids(), customerId, status: 'pending_payment', ...priced, createdAt: clock().toISOString() };
        await orders.save(created);
        return created;
      });

      // 2. Charge outside the transaction: never hold a database transaction open across a network call.
      let charge;
      try {
        charge = await payments.charge({ amountCents: order.totalCents, token: paymentToken, idempotencyKey: order.id });
      } catch (err) {
        // 3a. Compensate: give the stock back and record the failure, again atomically.
        await db.transaction(async () => {
          await catalog.release(order.lines);
          await orders.save(changeStatus(order, 'payment_failed'));
        });
        events.publish('order.payment_failed', { orderId: order.id, customerId, reason: err.code ?? 'error' });
        throw new DomainError('payment_failed', 'The payment was declined', { orderId: order.id });
      }

      // 3b. Success. Publish only after the commit: subscribers must never see an order that was rolled back.
      // Every write goes through db.transaction, even a single one: on a shared connection, a write made while
      // another request's transaction is open becomes part of that transaction (demos/shared-connection.mjs).
      const paid = { ...changeStatus(order, 'paid'), paymentId: charge.id };
      await db.transaction(() => orders.save(paid));
      events.publish('order.placed', { orderId: paid.id, customerId, totalCents: paid.totalCents });
      return paid;
    },

    async getOrder({ orderId, customerId }) {
      const order = await orders.findById(orderId);
      // Another customer's order is reported as missing, not forbidden: do not reveal that it exists (section 6.7).
      if (!order || order.customerId !== customerId) throw new DomainError('order_not_found', 'Order not found');
      return order;
    },
  };
}
```

```mermaid
sequenceDiagram
    participant S as orders.service
    participant DB as database
    participant P as payment gateway
    participant E as event bus
    S->>DB: transaction 1: price, reserve stock, save pending order
    S->>P: charge (no transaction open)
    alt charge succeeds
        S->>DB: transaction 2: save paid order
        S->>E: publish order.placed
    else charge fails
        S->>DB: transaction 2: release stock, save payment_failed
        S->>E: publish order.payment_failed
    end
```

- **The method reads like the business process**: reserve, charge, then confirm or compensate.
- **No transaction across the network call.** A transaction held open while waiting for a payment provider holds locks for seconds,
  and a slow provider then blocks every other checkout. Instead, a **compensating action** undoes the reservation if the charge fails
  (the same idea as a saga, [section 8.10](08-Advanced-Backend-Concepts.md#rules-if-you-do-split)).
- **The order id is the idempotency key**, so a retried charge cannot charge twice ([chapter 8](08-Advanced-Backend-Concepts.md)).
- **Events after the commit** (see [section 13.10](#1310-the-observer-pattern) for what goes wrong otherwise).

### A bug the tests did not catch at first

The first version saved the paid order with a plain `orders.save(paid)`, outside `db.transaction`. All tests passed, including a test
with 12 concurrent buyers. Mutation testing (removing the `db.transaction` wrappers) showed that no test noticed. The reason
is in [demos/shared-connection.mjs](examples/13-architecture/demos/shared-connection.mjs):

```text
1. B writes outside any transaction:  B's order exists after A's rollback? false
2. Every write in database.transaction: B's order exists after A's rollback? true
3. A second BEGIN on the same connection: cannot start a transaction within a transaction
```

With one shared connection (SQLite here; one client checked out from a pool behaves the same), a write made while **another request's**
transaction is open becomes **part of that transaction**, and is lost when it rolls back. The in-memory store fails the same way: its
rollback restores a snapshot taken before the other write. The fix:

- **Every write goes through `db.transaction`**, which runs transactions one after another on this connection
  ([src/shared/database.js](examples/13-architecture/src/shared/database.js)).
- **Two tests now force the overlap**: a slow, failing transaction runs while a payment (or a compensation) finishes. Both fail if
  either wrapper is removed.

With PostgreSQL and a pool, the equivalent rule is: a transaction gets **its own client** from the pool, and every query in it uses that
client ([section 7.8](07-Database-Integration.md#78-transactions)).

---

## 13.6 Dependency injection

### Introduction

**Dependency injection (DI)** means an object receives its collaborators from outside instead of creating or importing them itself.
`createOrdersService({ db, orders, catalog, payments, events, clock, ids })` does not know whether `payments` is a fake or a real
provider. [Section 10.3](10-Testing-and-Code-Quality.md#dependency-injection-first-module-mocking-second) showed why that makes testing
easy.

### Why it matters

DI is what lets one use case run with SQLite in tests and PostgreSQL in production, with a fake gateway on a laptop and a real one in
staging, with a fixed clock in tests. Without it, those choices are hard-coded imports, and tests need module mocking.

### Code example: a composition root

Someone still has to create the real objects. That happens in **one place**, the **composition root**.
[src/composition-root.js](examples/13-architecture/src/composition-root.js):

```js
// file: src/composition-root.js
// Dependency injection without a framework. This is the ONE place that knows every concrete class: it creates each
// object once, passes it to the objects that need it, and returns the finished application.
// Everything else receives its dependencies as arguments, so tests and scripts can swap any of them.
import { randomUUID } from 'node:crypto';
import { createMemoryDatabase, createSqliteDatabase } from './shared/database.js';
import { createEventBus } from './shared/events.js';
import { logged, pipeline, timed, validate } from './shared/pipeline.js';
import { createCatalog, createMemoryProductRepository, createSqliteProductRepository } from './modules/catalog/index.js';
import {
  createMemoryOrderRepository, createOrdersService, createSqliteOrderRepository, placeOrderSchema,
} from './modules/orders/index.js';
import { createPaymentGateway } from './modules/payments/index.js';
import { registerNotifications } from './modules/notifications/index.js';

// A factory for the whole storage layer: one switch, here, instead of `if (sqlite)` spread through the code.
const storage = {
  memory: () => {
    const db = createMemoryDatabase();
    return { db, products: createMemoryProductRepository(db), orders: createMemoryOrderRepository(db) };
  },
  sqlite: (config) => {
    const db = createSqliteDatabase(config.sqlitePath);
    return { db, products: createSqliteProductRepository(db), orders: createSqliteOrderRepository(db) };
  },
};

export function createMetrics() {
  const samples = new Map();
  return {
    record: (name, ms) => samples.set(name, [...(samples.get(name) ?? []), ms]),
    count: (name) => samples.get(name)?.length ?? 0,
  };
}

export function createContainer(config, overrides = {}) {
  const log = overrides.log ?? ((line) => console.log(line));
  const { db, products, orders } = storage[config.storage](config);
  const events = createEventBus({ log });
  const metrics = createMetrics();
  const catalog = createCatalog({ products });
  const payments = overrides.payments ?? createPaymentGateway(config.payments);
  const mailer = overrides.mailer ?? { send: async (to, text) => log(`mail to ${to}: ${text}`) };

  const ordersService = createOrdersService({
    db, orders, catalog, payments, events,
    clock: overrides.clock ?? (() => new Date()),
    ids: overrides.ids ?? randomUUID,
  });
  registerNotifications({ events, mailer });

  // Cross-cutting concerns wrap the use case; the service itself contains none of them.
  const placeOrder = pipeline(
    [logged('placeOrder', log), timed('placeOrder', metrics.record), validate(placeOrderSchema)],
    ordersService.placeOrder,
  );

  return { db, catalog, events, metrics, payments, mailer, placeOrder, getOrder: ordersService.getOrder };
}
```

- **Factory functions and closures**, not classes with decorators. In JavaScript, a function that takes its dependencies and returns an
  object is the simplest form of DI.
- **`overrides`** replace only the edges in tests: clock, ids, mailer, logger. The tests otherwise run the real wiring, so they also
  test the composition.
- **The order of creation is explicit**: storage, then events, then the modules that use them. A cycle (A needs B, B needs A) would be
  visible here at once.

### Comparison: wiring by hand or with a container

```text
┌──────────────┬─────────────────┬──────────────┬────────────────────┐
│ Approach     │ How             │ Good for     │ Watch out for      │
╞══════════════╪═════════════════╪══════════════╪════════════════════╡
│ Manual       │ Plain           │ Most Node    │ Gets long with     │
│ composition  │ functions, as   │ services     │ hundreds of        │
│ root         │ above           │              │ objects; split per │
│              │                 │              │ module             │
├──────────────┼─────────────────┼──────────────┼────────────────────┤
│ Awilix       │ Register        │ Large        │ Wiring errors      │
│              │ factories;      │ Express or   │ appear at run time │
│              │ resolved by     │ Fastify apps │                    │
│              │ parameter name  │              │                    │
├──────────────┼─────────────────┼──────────────┼────────────────────┤
│ InversifyJS, │ Classes with    │ Teams used   │ Decorators and     │
│ tsyringe     │ decorators and  │ to Java or   │ reflect-metadata;  │
│              │ tokens          │ .NET style   │ more ceremony      │
│              │                 │ DI           │                    │
├──────────────┼─────────────────┼──────────────┼────────────────────┤
│ NestJS       │ Built-in module │ Teams        │ The framework      │
│              │ system and DI   │ wanting a    │ shapes the whole   │
│              │ container       │ full         │ app                │
│              │                 │ framework    │                    │
└──────────────┴─────────────────┴──────────────┴────────────────────┘
```

Start manual. Reach for a container when the composition root becomes hard to read, not before.

---

## 13.7 The factory pattern

### Introduction

A **factory** is a function that decides **which** implementation to create, so callers ask for "a payment gateway" or "the storage
layer" and do not know the concrete classes.

### Why it matters

Without a factory, `if (config.provider === 'stripe')` checks spread through the code. With one, the choice is made once, at startup, in
one switch.

### Code example

[src/modules/payments/index.js](examples/13-architecture/src/modules/payments/index.js):

```js
// file: src/modules/payments/index.js
// The factory pattern: callers ask for "a payment gateway" and get the right implementation for the configuration.
// Every gateway has the same interface: charge({ amountCents, token, idempotencyKey }) -> { id }.
import { DomainError } from '../../shared/errors.js';

export function createPaymentGateway(config, { fetch = globalThis.fetch } = {}) {
  switch (config.provider) {
    case 'fake': return createFakeGateway(config);
    case 'http': return createHttpGateway(config, fetch);
    default: throw new Error(`Unknown payment provider: ${config.provider}`);
  }
}

// For development and tests. Token "tok_declined" is declined, like the test cards of real providers.
function createFakeGateway({ delayMs = 0 } = {}) {
  const charges = new Map();
  return {
    charges,
    async charge({ amountCents, token, idempotencyKey }) {
      await new Promise((r) => setTimeout(r, delayMs));
      if (token === 'tok_declined') throw new DomainError('card_declined', 'Card declined');
      if (!charges.has(idempotencyKey)) charges.set(idempotencyKey, { id: `ch_${charges.size + 1}`, amountCents });
      return charges.get(idempotencyKey);
    },
  };
}

// A real provider over HTTP, with a timeout and an idempotency key (chapter 8).
function createHttpGateway({ url, apiKey, timeoutMs = 5_000 }, fetch) {
  return {
    async charge({ amountCents, token, idempotencyKey }) {
      const res = await fetch(`${url}/charges`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}`, 'idempotency-key': idempotencyKey },
        body: JSON.stringify({ amount: amountCents, currency: 'usd', source: token }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await res.json();
      if (res.status === 402) throw new DomainError('card_declined', 'Card declined');
      if (!res.ok) throw new Error(`payment provider returned ${res.status}`);
      return { id: body.id };
    },
  };
}
```

- **Same interface, different implementations**: `charge({ amountCents, token, idempotencyKey })`. The fake declines `tok_declined`, the
  same convention real providers use for their test cards.
- **Unknown configuration fails at startup** (`Unknown payment provider: paypal`), not at the first checkout.
- **`fetch` is injected** into the HTTP gateway, so its test checks the request (URL, headers, idempotency key) without a network.
- The composition root contains a second factory, `storage`, choosing memory or SQLite repositories together with their database.

In JavaScript, **every `createX()` function is a factory**, and they replace most uses of `new`: they can return different types,
cached instances, or objects with private state in a closure.

---

## 13.8 The singleton pattern

### Introduction

A **singleton** is a class with exactly one instance, available globally. In Node, a module's top-level values are created once and
shared by every importer, so `export const registry = new Map()` behaves like a singleton without any extra code.

### Why it matters

Module singletons are everywhere: a database pool in `db.js`, a logger, a configuration object. They are convenient, and they cause
three classic problems: **hidden dependencies**, **state shared between tests**, and singletons that are **not single** at all.

### Measured: when is a module singleton really single?

[demos/singleton.mjs](examples/13-architecture/demos/singleton.mjs) uses a small local package,
[dual-counter](examples/13-architecture/demos/singleton/dual-counter/package.json), that ships separate ESM and CommonJS builds:

```js
// file: demos/singleton.mjs
// When is a module-level singleton really single?
import { createRequire } from 'node:module';
import * as esmCounter from 'dual-counter';
import * as again from 'dual-counter';
import { registry } from './singleton/registry.js';

const require = createRequire(import.meta.url);

console.log('1. Same specifier imported twice');
console.log('   same object:', esmCounter === again, '| next():', esmCounter.next(), again.next());

console.log('2. The same package through require() (the CommonJS build)');
const cjsCounter = require('dual-counter');
console.log(`   builds: ${esmCounter.build} and ${cjsCounter.build} | esm next(): ${esmCounter.next()} | cjs next(): ${cjsCounter.next()}`);

console.log('3. The same file with a different URL');
const copy = await import('./singleton/registry.js?copy');
registry.set('cart', 3);
console.log('   original sees cart:', registry.get('cart'), '| copy sees cart:', copy.registry.get('cart'));

console.log('4. Hidden shared state between two "tests" in one process');
function testA() { registry.set('user', 'alice'); return registry.size; }
function testB() { return registry.has('user') ? `fails: sees ${registry.get('user')} from testA` : 'passes'; }
console.log('   testA leaves', testA(), 'entries | testB', testB());
```

```text
1. Same specifier imported twice
   same object: true | next(): 1 2
2. The same package through require() (the CommonJS build)
   builds: esm and cjs | esm next(): 3 | cjs next(): 1
3. The same file with a different URL
   original sees cart: 3 | copy sees cart: undefined
4. Hidden shared state between two "tests" in one process
   testA leaves 2 entries | testB fails: sees alice from testA
```

- **1. One URL, one instance.** Node caches each module by its resolved URL.
- **2. The dual package hazard.** A package with separate `import` and `require` entry points loads **two copies** when one part of an
  app imports it and another requires it. Each copy has its own state: two "singleton" counters, two connection pools, two caches. The
  same happens when `node_modules` contains two versions of a package.
- **3. Different URL, different instance.** A query string, a symlinked path or a different case on a case-insensitive file system all
  create a new module instance.
- **4. Test pollution.** State created by one test is still there in the next, and test results depend on order.

### What to do instead

**Create shared objects once, in the composition root, and pass them in.** There is still exactly one pool and one logger, but every
user receives it explicitly, tests can create a fresh one, and nothing depends on module caching. Keep module-level state only for
things that are truly constant (configuration constants, compiled regular expressions, lookup tables).

---

## 13.9 The strategy pattern

### Introduction

A **strategy** is one of several interchangeable algorithms behind the same interface, chosen at run time. Shipping cost, tax rules,
discount types, payment providers and retry policies are typical examples.

### Why it matters

A growing `if/else` or `switch` over "type" is the usual alternative. Every new type then edits working code, and every edit risks the
other types. With strategies, a new type is a new entry: the open/closed principle
([section 10.11](10-Testing-and-Code-Quality.md#1011-clean-code-and-solid-principles)).

### Code example

[src/modules/orders/shipping.js](examples/13-architecture/src/modules/orders/shipping.js):

```js
// file: src/modules/orders/shipping.js
// The strategy pattern: one interface (cost), interchangeable implementations chosen at run time by name.
// A new method is a new entry here; the code that prices an order does not change.
export const shippingStrategies = {
  standard: { label: 'Standard (3-5 days)', cost: ({ subtotalCents }) => (subtotalCents >= 5_000 ? 0 : 499) },
  express: { label: 'Express (next day)', cost: ({ weightGrams }) => 999 + 200 * Math.ceil(weightGrams / 1_000) },
  pickup: { label: 'Store pickup', cost: () => 0 },
};
```

- **A strategy in JavaScript is an object with a function** (or just a function). No class hierarchy is needed.
- **`priceOrder` picks the strategy by name** and calls `strategy.cost({ subtotalCents, weightGrams })`. It never mentions
  `express` or `pickup`.
- **The proof**: a domain test adds a `drone` strategy and prices an order with it, without changing `priceOrder`.
- **The schema derives its allowed values from the same object** (`z.enum(Object.keys(shippingStrategies))` in
  [orders.schemas.js](examples/13-architecture/src/modules/orders/orders.schemas.js)), so the list cannot get out of step.

```text
$ node scripts/place-order.js alice kb-1:1 cable-1:2 --shipping express
paid: …  subtotal 11597  shipping 1399  total 12996
```

Express costs 9.99 plus 2.00 per started kilogram: 1.3 kg rounds up to 2 kg, giving 13.99. The domain tests check the edges
(1,000 g and 1,001 g; a subtotal of 49.99 and 50.00).

---

## 13.10 The observer pattern

### Introduction

In the **observer** (publish/subscribe) pattern, a subject announces that something happened, and any number of observers react, without
the subject knowing them. Node's `EventEmitter` is an observer implementation; [section 4.5](04-Core-Modules.md#real-world-usage-an-in-process-event-bus)
built a safe event bus on it, and [section 8.1](08-Advanced-Backend-Concepts.md#81-event-driven-architecture) compared in-process events
with message brokers.

### Why it matters

Observers decouple modules: the orders module publishes `order.placed`; notifications, analytics and loyalty subscribe. Adding a
subscriber changes nothing in orders. [src/modules/notifications/index.js](examples/13-architecture/src/modules/notifications/index.js):

```js
// file: src/modules/notifications/index.js
// Reacts to events from other modules. The orders module does not know this module exists.
const dollars = (cents) => (cents / 100).toFixed(2);

export function registerNotifications({ events, mailer }) {
  const unsubscribe = [
    events.subscribe('order.placed', (e) => mailer.send(e.customerId, `Order ${e.orderId} confirmed, total ${dollars(e.totalCents)} USD`)),
    events.subscribe('order.payment_failed', (e) => mailer.send(e.customerId, `Payment for order ${e.orderId} failed`)),
  ];
  return () => unsubscribe.forEach((off) => off());
}
```

### Measured: publishing inside a transaction

[demos/events-in-transaction.mjs](examples/13-architecture/demos/events-in-transaction.mjs) places an order whose second line is out of
stock, so its transaction rolls back:

```text
naive:  transaction failed (out_of_stock)
        orders in database: 0 | emails sent: 1 -> "Order o-1 confirmed, total 89.99 USD"
service: placeOrder failed (out_of_stock)
        orders in database: 0 | emails sent: 0 | keyboard stock still 10
```

The naive version published `order.placed` as soon as the order row was written. The transaction then rolled back, and the customer
received a confirmation for an order that does not exist. The service publishes **after the commit**.

### Rules for in-process events

- **Publish after commit.** Never inside a transaction that can still roll back.
- **Subscribers run during `publish`.** In the CLI output above, the email line appears **before** `placeOrder: ok`: the subscriber
  started synchronously inside `publish`. A slow synchronous subscriber slows checkout; keep subscribers short or hand work to a queue.
- **A failing subscriber must not fail the publisher.** The bus catches and logs it; a test throws from a subscriber and the order is
  still paid.
- **In-process events are lost on a crash** between the commit and the publish. When that matters (emails customers rely on, billing),
  use the **transactional outbox**: write the event to a table in the same transaction, and publish from there
  ([section 8.11](08-Advanced-Backend-Concepts.md#the-transactional-outbox)).

---

## 13.11 The middleware pattern

### Introduction

**Middleware** is a chain of functions, each receiving the input and a `next()` to call the rest of the chain. It is the
chain-of-responsibility pattern, and Express is built on it ([section 5.4](05-Express-and-API-Development.md#54-middleware)). The same
pattern is useful **outside HTTP**: around use cases, queue jobs or outgoing calls.

### Why it matters

Logging, timing, validation, authorization checks, retries and caching apply to many operations. As middleware, each is written once and
combined per operation; the service code contains none of them.

### Code example: a pipeline for use cases

[src/shared/pipeline.js](examples/13-architecture/src/shared/pipeline.js):

```js
// file: src/shared/pipeline.js
// The middleware pattern, outside Express: each step receives the context and a next() that runs the rest.
// Steps run in order on the way in and in reverse order on the way out (the "onion").
export function pipeline(steps, handler) {
  return function run(input) {
    const ctx = { input, meta: {} };
    const dispatch = (i) => (i === steps.length ? handler(ctx.input, ctx) : steps[i](ctx, () => dispatch(i + 1)));
    return Promise.try(dispatch, 0);
  };
}

// Reusable steps for any command.
export const validate = (schema) => async (ctx, next) => {
  ctx.input = schema.parse(ctx.input);            // throws ZodError: mapped to 400 by the controller
  return next();
};

export const timed = (name, record) => async (ctx, next) => {
  const start = performance.now();
  try { return await next(); } finally { record(name, performance.now() - start); }
};

export const logged = (name, log) => async (ctx, next) => {
  log(`${name}: start`);
  try {
    const result = await next();
    log(`${name}: ok`);
    return result;
  } catch (err) {
    log(`${name}: failed (${err.code ?? err.name})`);
    throw err;
  }
};
```

The composition root wraps `placeOrder` in `[logged, timed, validate(placeOrderSchema)]`, so HTTP, the CLI and tests all get the same
validation and logs. [demos/pipeline.mjs](examples/13-architecture/demos/pipeline.mjs):

```text
valid input:
  -> outer
  -> inner
     handler({"quantity":2})
  <- inner
  <- outer
  result: done
invalid input:
  -> outer
  -> inner
  <- inner
  <- outer
  error: ZodError quantity Too small: expected number to be >=1
the logged and timed steps used for placeOrder:
  placeOrder: start
  placeOrder: failed (payment_failed)
  timings recorded: 1 (also for failures)
```

- **The onion**: steps enter in order and leave in reverse. Code after `await next()` sees the result or the error.
- **`validate` replaces the input** with the parsed value: unknown fields are dropped (`extra` is gone) and values take the schema's
  types. A mutation test showed that nothing checked this at first; a test now sends `{ quantity: '3', isAdmin: true }` and expects
  `{ quantity: 3 }`.
- **`timed` uses `finally`**, so failures are measured too. Timing only successes hides slow failures, often the most interesting ones.
- **`Promise.try`** turns a synchronous throw in any step into a rejected promise, so callers handle one kind of failure.

---

## 13.12 Monolith vs microservices

### Introduction

A **monolith** is one deployable application. **Microservices** are several, each owning its data and communicating over the network.
[Section 8.10](08-Advanced-Backend-Concepts.md#810-microservices-fundamentals) compared them and recommended starting with a **modular
monolith**: one deployable, divided into modules with clear boundaries. This section shows how to keep those boundaries, what crossing a
network boundary costs, and how to extract a service when the time comes.

### Why it matters

A monolith without boundaries becomes a "big ball of mud" that no one can split. Microservices without good boundaries become a
**distributed monolith**: every change needs several services deployed together, with network failures added. Both problems are about
boundaries, not deployment.

### Module boundaries as code

The rules of this example, enforced by [scripts/check-architecture.js](examples/13-architecture/scripts/check-architecture.js) and run as a
test:

```js
// file: scripts/check-architecture.js
// Module boundaries, enforced. Usage: node scripts/check-architecture.js [rootDir]   (exit 1 on violations)
// Rules:
//   1. A module imports another module only through its public API (modules/<name>/index.js).
//   2. Domain files (order.js, shipping.js) import nothing but other domain code: no packages, no node:, no I/O.
//   3. Only controllers and src/app.js import express: HTTP stays at the edge.
//   4. src/shared imports no module: shared code must not depend on business code.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DOMAIN_FILES = new Set(['order.js', 'shipping.js']);

function* jsFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* jsFiles(path);
    else if (entry.name.endsWith('.js')) yield path;
  }
}

const importsOf = (source) => [...source.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
const moduleOf = (path, src) => { const parts = relative(src, path).split(sep); return parts[0] === 'modules' ? parts[1] : null; };

export function checkArchitecture(root) {
  const src = join(root, 'src');
  const violations = [];
  for (const file of jsFiles(src)) {
    const rel = relative(root, file);
    const from = moduleOf(file, src);
    const inShared = relative(src, file).startsWith(`shared${sep}`);
    for (const spec of importsOf(readFileSync(file, 'utf8'))) {
      const isRelative = spec.startsWith('.');
      const target = isRelative ? resolve(dirname(file), spec) : null;
      const to = target ? moduleOf(target, src) : null;
      if (to && from && to !== from && relative(join(src, 'modules', to), target) !== 'index.js') {
        violations.push(`${rel}: imports ${spec} (rule 1: use modules/${to}/index.js)`);
      }
      if (DOMAIN_FILES.has(file.split(sep).at(-1)) && (!isRelative || moduleOf(target, src) !== from) && !spec.endsWith('shared/errors.js')) {
        violations.push(`${rel}: imports ${spec} (rule 2: domain code stays pure)`);
      }
      if (spec === 'express' && !file.endsWith('.controller.js') && rel !== join('src', 'app.js')) {
        violations.push(`${rel}: imports express (rule 3: HTTP only in controllers)`);
      }
      if (inShared && to) violations.push(`${rel}: imports ${spec} (rule 4: shared must not depend on modules)`);
    }
  }
  return violations;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const violations = checkArchitecture(root);
  for (const v of violations) console.log(v);
  console.log(`${violations.length} violation(s)`);
  process.exitCode = violations.length ? 1 : 0;
}
```

Against the application and against [bad/](examples/13-architecture/bad/), a folder of deliberate violations:

```text
$ node scripts/check-architecture.js
0 violation(s)

$ node scripts/check-architecture.js bad
src/modules/catalog/index.js: imports express (rule 3: HTTP only in controllers)
src/modules/orders/order.js: imports node:sqlite (rule 2: domain code stays pure)
src/modules/orders/orders.service.js: imports ../catalog/catalog.repository.js (rule 1: use modules/catalog/index.js)
src/shared/helpers.js: imports ../modules/orders/index.js (rule 4: shared must not depend on modules)
4 violation(s)
```

A regular-expression checker is enough to show the idea. In a real project, use **dependency-cruiser** or ESLint's
`no-restricted-imports` (or `import/no-restricted-paths`), and in a monorepo, separate packages with their own `package.json`
`exports`, which Node itself enforces.

**Signs that a boundary is right**: a module has a small public API, it owns its tables (no other module queries them), and most changes
stay inside it. **Signs that it is wrong**: two modules always change together, or a transaction must span both. In this example,
`placeOrder` reserves stock in the catalog inside the orders transaction; that is cheap in a monolith and would need a saga if catalog
became a separate service.

### Measured: the cost of a network boundary

[demos/boundary-cost.mjs](examples/13-architecture/demos/boundary-cost.mjs) runs the same catalog lookup as a function call and as an HTTP
call to the catalog on the same machine:

```text
in-process call               1.8 µs per call
HTTP, localhost, keep-alive    246.6 µs per call
HTTP is about 138x slower, before any real network, TLS, retries or auth
catalog service stopped: ECONNREFUSED; the in-process call cannot fail this way
```

On Node 24 the same run gave 1.7 µs and 265 µs. Between real machines, add network latency (typically 0.5 to 2 ms within a data
center), TLS, authentication between services, serialization of larger payloads, and timeouts and retries for the calls that fail.
A page that makes 20 internal calls in sequence pays all of that 20 times.

### When to extract a service

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Reason                    │ Example                                │
╞═══════════════════════════╪════════════════════════════════════════╡
│ Independent deployment    │ The payments team releases daily       │
│ for a separate team       │ without coordinating with checkout     │
├───────────────────────────┼────────────────────────────────────────┤
│ Very different scaling or │ Image processing needs CPU-heavy       │
│ resource needs            │ workers; the API does not              │
├───────────────────────────┼────────────────────────────────────────┤
│ Different reliability or  │ Card data isolated in a PCI-scoped     │
│ security requirements     │ service                                │
├───────────────────────────┼────────────────────────────────────────┤
│ A technology the rest     │ A machine-learning model served from   │
│ cannot use                │ Python                                 │
├───────────────────────────┼────────────────────────────────────────┤
│ Fault isolation           │ A crash in report generation must not  │
│                           │ take down checkout                     │
└───────────────────────────┴────────────────────────────────────────┘
```

"The code is messy" is **not** on the list: messy code in one process becomes messy code across many, with a network in between.

### How to extract: the strangler fig

```mermaid
flowchart LR
    C["Clients"] --> R["Router / API gateway"]
    R -- "/orders, /catalog" --> M["Monolith"]
    R -- "/payments (moved)" --> P["Payments service<br/>own database"]
    M -- "HTTP or events" --> P
```

1. **Make it a module first**, with a public API, its own tables, and a boundary check, inside the monolith.
2. **Replace in-process calls with calls through an interface** that can be implemented over HTTP or a queue (a port, as in 13.3).
3. **Deploy the module as a service** behind that interface; route its traffic there, step by step, while the monolith keeps the rest.
4. **Move its data** into its own database; replace cross-module transactions with sagas and the outbox (chapter 8).
5. **Remove the old code** from the monolith.

---

## 13.13 Designing maintainable and scalable backends

### Introduction

Maintainability is how cheaply the system can be changed; scalability is how well it handles more load, data and people. Most of what
makes a backend scale technically was covered in [chapter 9](09-Performance-and-Scalability.md); this section collects the design
decisions that keep it changeable.

### Principles

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Principle     │ What it means in practice                          │
╞═══════════════╪════════════════════════════════════════════════════╡
│ High          │ Code that changes together lives together (modules │
│ cohesion, low │ by feature); modules talk through small public     │
│ coupling      │ APIs                                               │
├───────────────┼────────────────────────────────────────────────────┤
│ Dependencies  │ Domain rules depend on nothing; frameworks and     │
│ point inwards │ databases are details at the edge                  │
├───────────────┼────────────────────────────────────────────────────┤
│ Explicit over │ Dependencies passed in, not imported singletons;   │
│ implicit      │ configuration validated at startup; errors with    │
│               │ codes                                              │
├───────────────┼────────────────────────────────────────────────────┤
│ Pure core,    │ Rules in pure functions; I/O in a thin layer       │
│ thin shell    │ around them (functional core, imperative shell)    │
├───────────────┼────────────────────────────────────────────────────┤
│ Stateless     │ No session or cache in memory that another         │
│ processes     │ instance needs; state in databases and Redis       │
│               │ (section 9.5)                                      │
├───────────────┼────────────────────────────────────────────────────┤
│ Design for    │ Timeouts, retries with idempotency, compensations; │
│ failure       │ every network call can fail                        │
├───────────────┼────────────────────────────────────────────────────┤
│ Boundaries    │ Contract tests for ports; architecture tests for   │
│ are tested    │ module rules                                       │
├───────────────┼────────────────────────────────────────────────────┤
│ Simple first  │ Patterns when the problem appears, not in advance: │
│               │ YAGNI                                              │
└───────────────┴────────────────────────────────────────────────────┘
```

### Patterns, and when not to use them

```text
┌───────────────┬───────────────────────────┬────────────────────────┐
│ Pattern       │ Use when                  │ Overkill when          │
╞═══════════════╪═══════════════════════════╪════════════════════════╡
│ Repository    │ Data access worth hiding; │ One table, simple      │
│               │ several back ends or fast │ CRUD, ORM already      │
│               │ tests                     │ clean                  │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Service layer │ Use cases with several    │ A pass-through from    │
│               │ steps or entry points     │ controller to          │
│               │                           │ repository             │
├───────────────┼───────────────────────────┼────────────────────────┤
│ DI container  │ Hundreds of objects;      │ A composition root of  │
│               │ manual wiring hard to     │ 50 lines               │
│               │ read                      │                        │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Factory       │ The implementation        │ Only one               │
│               │ depends on configuration  │ implementation exists  │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Singleton     │ True constants            │ Anything with state,   │
│ (module       │                           │ connections or test    │
│ state)        │                           │ impact                 │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Strategy      │ Several variants of one   │ Two fixed cases that   │
│               │ algorithm, growing        │ will never change      │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Observer      │ Several independent       │ One caller needs the   │
│ (events)      │ reactions to one fact     │ result right away      │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Middleware    │ Cross-cutting concerns    │ One operation with one │
│ pipeline      │ over many operations      │ concern                │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Microservices │ Team, scaling or          │ One team, one product, │
│               │ isolation needs from      │ early stage            │
│               │ 13.12                     │                        │
└───────────────┴───────────────────────────┴────────────────────────┘
```

### Recording decisions

Write down significant decisions as **Architecture Decision Records (ADRs)**: short Markdown files in the repository
(`docs/adr/0007-use-modular-monolith.md`) with the **context**, the **decision**, and its **consequences**. Six months later, "why
is it like this?" has an answer, and changing the decision is a new ADR, not an argument.

---

## Best practices

1. **Organize by feature (module), then by layer** inside each module.
2. **Keep domain rules pure**: no I/O, clock or randomness; pass them in.
3. **Thin controllers**: parse, call one use case, present. Map error codes to statuses in one place.
4. **One service method per use case**, reading like the business process, owning the transaction boundary.
5. **Never hold a transaction across a network call**; use compensating actions.
6. **Every write in a transaction on a shared connection**, or one connection per transaction.
7. **Publish events after commit**; use the outbox when losing one is not acceptable.
8. **Wire everything in a composition root**; pass dependencies explicitly.
9. **Factories decide implementations once**, at startup, and fail fast on unknown configuration.
10. **Avoid stateful module singletons**; beware dual packages and duplicate versions.
11. **Strategies for growing variants**; derive validation from the same registry.
12. **Cross-cutting concerns as middleware**, around use cases as well as HTTP.
13. **Enforce module boundaries with a test** and contract-test every port.
14. **Start with a modular monolith**; extract services for team, scaling or isolation reasons, using the strangler fig.

---

## Common mistakes

```text
┌──────────────────────┬────────────────────────┬────────────────────┐
│ Mistake              │ Result                 │ Fix                │
╞══════════════════════╪════════════════════════╪════════════════════╡
│ Business logic in    │ Only HTTP can use it;  │ Service layer      │
│ controllers          │ tests need a server    │                    │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Folders by technical │ Every feature spread   │ Modules by feature │
│ kind                 │ over the whole tree    │                    │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Domain code          │ Slow tests; rules tied │ Pass data in;      │
│ importing the        │ to one database        │ repositories at    │
│ database             │                        │ the edge           │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Transaction around a │ Locks held for         │ Charge outside;    │
│ payment call         │ seconds; checkout      │ compensate on      │
│                      │ stalls                 │ failure            │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Write outside the    │ Lost when another      │ Every write in     │
│ transaction on a     │ request rolls back     │ db.transaction     │
│ shared connection    │                        │                    │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Event published      │ Emails for orders that │ Publish after      │
│ inside the           │ do not exist           │ commit, or outbox  │
│ transaction          │                        │                    │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Stateful module      │ Test pollution; two    │ Create in the      │
│ singletons           │ instances with dual    │ composition root,  │
│                      │ packages               │ pass in            │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Growing switch over  │ Every new type edits   │ Strategy registry  │
│ type                 │ working code           │                    │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Repository with      │ Business rules leak    │ Domain-shaped      │
│ generic CRUD only    │ into callers           │ methods            │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Microservices for    │ A distributed monolith │ Fix boundaries     │
│ messy code           │                        │ inside a modular   │
│                      │                        │ monolith first     │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Shared database      │ Hidden coupling; no    │ Each service owns  │
│ between services     │ independent deploys    │ its data           │
├──────────────────────┼────────────────────────┼────────────────────┤
│ Patterns everywhere  │ Ceremony with no       │ Introduce a        │
│ from day one         │ benefit                │ pattern when the   │
│                      │                        │ problem appears    │
└──────────────────────┴────────────────────────┴────────────────────┘
```

---

## Key takeaways

- **Layers and modules make changes local**: a new shipping method is one entry, a new storage back end is one factory, a new entry
  point (the CLI) reuses the service unchanged.
- **The service owns the transaction boundary**, never holds it across a network call, and compensates on failure.
- **A write outside the transaction on a shared connection is lost** when another request's transaction rolls back. Twelve concurrent
  buyers did not reveal it; only mutation testing and a test that forces the overlap did.
- **Publishing inside a transaction sent an email for an order that never existed.** Publish after commit.
- **Module singletons are not always single**: the ESM and CommonJS builds of one package kept separate counters.
- **A function call took 1.8 µs; the same call over localhost HTTP took about 250 µs**, before any real network. Boundaries between
  services are expensive; boundaries between modules are free.
- **Boundaries written as tests survive**; boundaries written in a README erode.

---

## Practical exercises

**1. A new strategy.** Add a `same_day` shipping method: 19.99, only for orders under 5 kg; above that, `priceOrder` must reject it with
a business error. Write the domain tests first. Which files did you change, and which did you not need to touch?

**2. A refund use case.** Add `refundOrder({ orderId, customerId })`: only `paid` orders, the gateway's `refund` with an idempotency key,
stock returned, status `refunded`, an `order.refunded` event. Update the transitions table, the fake gateway, the HTTP route
(`POST /orders/:id/refund`) and the error mapping.

**3. Break a boundary.** Make `orders.service.js` import `createSqliteProductRepository` directly from the catalog module's internals.
Run `npm test`. Then explain what would have to change in the service if the catalog became a separate service.

**4. Fix the singleton.** Write a module `db.js` that exports a pool as a module-level singleton, and two tests that interfere through
it. Refactor so the pool is created in the composition root and passed in, and show that the tests no longer interfere.

**5. An outbox.** Replace the in-process `events.publish` after commit with an `outbox` table written **in** the transaction, plus a
small relay that reads unsent rows, publishes them and marks them sent. Write a test where the process "crashes" between commit and
publish, and show that the event is still delivered.

**6. Price the boundary.** Extend `demos/boundary-cost.mjs` to call the catalog service 20 times in sequence and 20 times in parallel
with `Promise.all`. Compare with 20 in-process calls, and decide what a page with 20 product lookups should do if catalog becomes a
service.

---

## Related files

- Previous: [12-Production-and-Deployment.md](12-Production-and-Deployment.md)
- [00-README.md](00-README.md): roadmap
- [examples/13-architecture/](examples/13-architecture/): all code; `sh run-all.sh`
- Next: [14-NodeJS-Cheat-Sheet.md](14-NodeJS-Cheat-Sheet.md): a quick reference for the whole handbook

## Sources

- Martin Fowler, [Patterns of Enterprise Application Architecture](https://martinfowler.com/eaaCatalog/) (repository, service layer,
  unit of work) and [StranglerFigApplication](https://martinfowler.com/bliki/StranglerFigApplication.html)
- Alistair Cockburn, [Hexagonal architecture](https://alistair.cockburn.us/hexagonal-architecture/)
- Gamma, Helm, Johnson, Vlissides, *Design Patterns* (factory, singleton, strategy, observer, chain of responsibility)
- [Node.js 26: Modules: packages](https://nodejs.org/docs/latest-v26.x/api/packages.html) (conditional exports) and
  [SQLite](https://nodejs.org/docs/latest-v26.x/api/sqlite.html)
- Michael Nygard, [Documenting architecture decisions](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)
- Sam Newman, *Monolith to Microservices* (O'Reilly)
