# Chapter 17 — Real-World Database Project: an Online Shop

> **Goal of this chapter:** put the whole handbook to work on one system. You will go from requirements to an ER
> diagram, a schema that rejects bad data, a Node.js API whose checkout survives concurrency, background workers,
> reports, measured indexes, and tests that were themselves tested. The complete project is
> [examples/17-ecommerce/](examples/17-ecommerce/): 20 integration tests, run as a restricted database role.
> Building it exposed a race that charged a customer for the wrong items, and three planned indexes that turned
> out to be useless or harmful. Both stories are told here.
>
> **Prerequisites:** chapters 4-9, 12 and 13; chapters 15-16 for roles and operations.
> **Next:** [18-PostgreSQL-Cheat-Sheet.md](18-PostgreSQL-Cheat-Sheet.md)

---

## Table of contents

- [17.1 Setup](#171-setup)
- [17.2 Requirements and invariants](#172-requirements-and-invariants)
- [17.3 The data model](#173-the-data-model)
- [17.4 The schema, decision by decision](#174-the-schema-decision-by-decision)
- [17.5 Rules in the database](#175-rules-in-the-database)
- [17.6 Checkout](#176-checkout)
- [17.7 Payments, cancellation and expiry](#177-payments-cancellation-and-expiry)
- [17.8 The outbox and the worker](#178-the-outbox-and-the-worker)
- [17.9 Indexes: measured, not guessed](#179-indexes-measured-not-guessed)
- [17.10 Catalog queries and reports](#1710-catalog-queries-and-reports)
- [17.11 Least privilege](#1711-least-privilege)
- [17.12 Testing, and testing the tests](#1712-testing-and-testing-the-tests)
- [17.13 Before production](#1713-before-production)
- [Common mistakes](#common-mistakes)
- [Best practices](#best-practices)
- [Key takeaways](#key-takeaways)
- [Practical exercise](#practical-exercise)
- [Related files](#related-files)

---

## 17.1 Setup

🟢 **Essential**

```bash
# PostgreSQL: the pg-learn container from 00-README.md section 6
docker exec pg-learn psql -U dev -d learn -c 'CREATE DATABASE ecommerce'
cd examples/17-ecommerce && npm ci
export OWNER_URL=postgresql://dev:devpassword@localhost:5432/ecommerce
export DATABASE_URL=postgresql://shop_api:api-pw@localhost:5432/ecommerce
export WEBHOOK_SECRET=change-me-please
npm test
```

```text
┌──────────────────────────────────────┬─────────────────────────────┐
│ File                                 │ Contents                    │
╞══════════════════════════════════════╪═════════════════════════════╡
│ db/01-schema.sql                     │ Tables, keys, constraints   │
├──────────────────────────────────────┼─────────────────────────────┤
│ db/02-functions.sql                  │ Status triggers, invariant  │
│                                      │ view                        │
├──────────────────────────────────────┼─────────────────────────────┤
│ db/03-seed.sql, db/04-roles.sql,     │ Sample data, API role,      │
│ db/05-indexes.sql                    │ measured indexes            │
├──────────────────────────────────────┼─────────────────────────────┤
│ db/load-test.sql, db/reports.sql     │ 300,000 orders; business    │
│                                      │ reports                     │
├──────────────────────────────────────┼─────────────────────────────┤
│ src/orders.ts                        │ Checkout, payment,          │
│                                      │ cancellation, expiry        │
├──────────────────────────────────────┼─────────────────────────────┤
│ src/catalog.ts, src/outbox.ts,       │ Search and reviews, outbox, │
│ src/app.ts                           │ HTTP routes                 │
├──────────────────────────────────────┼─────────────────────────────┤
│ test/shop.test.ts                    │ 20 integration tests        │
└──────────────────────────────────────┴─────────────────────────────┘
```

⚠️ `npm test` and `npm run db:reset` **drop and recreate** the schema `shop`.

---

## 17.2 Requirements and invariants

🟢 **Essential**

Features: browse and search products with variants; a cart; checkout with coupons; payment by webhook; cancellation;
automatic expiry of unpaid orders; reviews by real buyers; reports.

Features tell you which tables to create. **Invariants** tell you how to write the code: statements that must be
true at every moment, whatever happens concurrently.

```text
┌─────────────────────────────────┬──────────────────────────────────┐
│ Invariant                       │ Enforced by                      │
╞═════════════════════════════════╪══════════════════════════════════╡
│ Never sell more than we have    │ Row locks + CHECK (reserved <=   │
│                                 │ on_hand)                         │
├─────────────────────────────────┼──────────────────────────────────┤
│ Reserved stock = items of       │ One transaction per change;      │
│ pending orders                  │ checked by a view                │
├─────────────────────────────────┼──────────────────────────────────┤
│ Stock on hand = sum of the      │ One transaction per change;      │
│ stock ledger                    │ checked by a view                │
├─────────────────────────────────┼──────────────────────────────────┤
│ A retried checkout creates one  │ UNIQUE (customer_id,             │
│ order                           │ idempotency_key) + lock          │
├─────────────────────────────────┼──────────────────────────────────┤
│ A repeated webhook is applied   │ UNIQUE (event_id)                │
│ once                            │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ An order has at most one        │ Partial unique index             │
│ accepted payment                │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ A coupon is never overused      │ Atomic UPDATE + CHECK            │
├─────────────────────────────────┼──────────────────────────────────┤
│ What is charged = what is       │ Cart read once, under lock       │
│ shipped                         │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Order status only moves along   │ Trigger                          │
│ legal paths                     │                                  │
├─────────────────────────────────┼──────────────────────────────────┤
│ Old orders never change when    │ Copied name, price and address   │
│ the catalog does                │                                  │
└─────────────────────────────────┴──────────────────────────────────┘
```

---

## 17.3 The data model

🟢 **Essential**

```mermaid
erDiagram
    customers ||--o{ addresses : has
    customers ||--o{ cart_items : "puts in cart"
    customers ||--o{ orders : places
    customers ||--o{ reviews : writes
    categories ||--o{ categories : "parent of"
    categories ||--o{ products : contains
    products ||--o{ variants : "sold as"
    products ||--o{ reviews : receives
    variants ||--|| inventory : "stock of"
    variants ||--o{ stock_movements : ledger
    variants ||--o{ cart_items : in
    variants ||--o{ order_items : in
    orders ||--|{ order_items : contains
    orders ||--o{ payments : "paid by"
    orders ||--o{ order_events : history
    orders ||--o| coupon_redemptions : uses
    coupons ||--o{ coupon_redemptions : "redeemed in"
```

(`outbox` stands alone: it stores messages about the other tables.)

### 🍃 MongoDB comparison

```text
┌────────────────────┬─────────────────────────┬─────────────────────┐
│ Part               │ Typical MongoDB design  │ Here                │
╞════════════════════╪═════════════════════════╪═════════════════════╡
│ Order lines        │ Embedded array in the   │ order_items table,  │
│                    │ order                   │ with copied name    │
│                    │                         │ and price           │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Product attributes │ Free-form document      │ jsonb column        │
│                    │                         │ (chapter 10)        │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Category tree      │ Array of ancestors      │ parent_id +         │
│                    │                         │ recursive CTE       │
│                    │                         │ (chapter 7)         │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Stock              │ $inc with a filter      │ Atomic UPDATE / row │
│                    │                         │ lock + CHECK        │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Multi-document     │ session.withTransaction │ BEGIN ... COMMIT    │
│ checkout           │ ()                      │                     │
├────────────────────┼─────────────────────────┼─────────────────────┤
│ Shipping address   │ Embedded copy           │ jsonb copy:         │
│ in the order       │                         │ embedding is right  │
│                    │                         │ here too            │
└────────────────────┴─────────────────────────┴─────────────────────┘
```

---

## 17.4 The schema, decision by decision

🟢 **Essential**

**Stock has its own table**, because it changes constantly while variants rarely do. `reserved` holds stock for
unpaid orders:

```sql
CREATE TABLE inventory (
    variant_id bigint PRIMARY KEY REFERENCES variants,
    on_hand    int NOT NULL CONSTRAINT inventory_on_hand_ok  CHECK (on_hand >= 0),
    reserved   int NOT NULL DEFAULT 0
               CONSTRAINT inventory_reserved_ok CHECK (reserved >= 0 AND reserved <= on_hand)
);
```

**Orders copy what must not change**, compute the total in the database, and carry their idempotency key:

```sql
CREATE TABLE orders (
    id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_id      bigint NOT NULL REFERENCES customers,
    status           order_status NOT NULL DEFAULT 'pending',
    coupon_id        int REFERENCES coupons,
    subtotal         numeric(12,2) NOT NULL CHECK (subtotal >= 0),
    discount         numeric(12,2) NOT NULL DEFAULT 0,
    shipping         numeric(12,2) NOT NULL DEFAULT 0 CHECK (shipping >= 0),
    total            numeric(12,2) GENERATED ALWAYS AS (subtotal - discount + shipping) STORED,
    shipping_address jsonb NOT NULL,            -- a copy: editing an address must not rewrite history
    idempotency_key  text NOT NULL,
    request_hash     text NOT NULL,
    placed_at        timestamptz NOT NULL DEFAULT now(),
    expires_at       timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
    CHECK (discount BETWEEN 0 AND subtotal),
    CONSTRAINT orders_idempotency UNIQUE (customer_id, idempotency_key)
);
CREATE TABLE order_items (
    order_id   bigint NOT NULL REFERENCES orders ON DELETE CASCADE,
    variant_id bigint NOT NULL REFERENCES variants,
    sku        text NOT NULL,                   -- sku, name, price: copied at purchase time
    name       text NOT NULL,
    unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
    quantity   int NOT NULL CHECK (quantity > 0),
    line_total numeric(12,2) GENERATED ALWAYS AS (unit_price * quantity) STORED,
    PRIMARY KEY (order_id, variant_id)
);
```

**Payments deduplicate themselves**:

```sql
CREATE TABLE payments (
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id     bigint NOT NULL REFERENCES orders,
    event_id     text NOT NULL CONSTRAINT payments_event_key UNIQUE,   -- webhook deduplication
    amount       numeric(12,2) NOT NULL CHECK (amount > 0),
    status       text NOT NULL CHECK (status IN ('accepted', 'refund_due', 'refunded')),
    reason       text,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_order_idx ON payments (order_id);
CREATE UNIQUE INDEX payments_one_accepted ON payments (order_id) WHERE status = 'accepted';
```

```text
┌───────────────────────────────┬────────────────────────────────────┐
│ Decision                      │ Why                                │
╞═══════════════════════════════╪════════════════════════════════════╡
│ numeric(12,2) for money       │ Exact decimals (chapter 3)         │
├───────────────────────────────┼────────────────────────────────────┤
│ Generated columns total,      │ Cannot disagree with their inputs  │
│ line_total                    │                                    │
├───────────────────────────────┼────────────────────────────────────┤
│ Partial unique index on       │ At most one default address per    │
│ is_default                    │ customer                           │
├───────────────────────────────┼────────────────────────────────────┤
│ tstzrange for coupon validity │ valid @> now() replaces two        │
│                               │ comparisons                        │
├───────────────────────────────┼────────────────────────────────────┤
│ Percent off limited to 90     │ See below                          │
├───────────────────────────────┼────────────────────────────────────┤
│ Append-only ledger + current  │ The balance is fast, the ledger    │
│ balance                       │ explains it                        │
├───────────────────────────────┼────────────────────────────────────┤
│ Named constraints             │ The API maps them to messages      │
│                               │ (chapter 13.13)                    │
└───────────────────────────────┴────────────────────────────────────┘
```

### 🐛 Design bug: an order nobody could pay

The first version allowed `percent_off` up to 100. An order of 100.00 or more ships free, so a 100% coupon gives
`total = 0`, and `payments.amount > 0` can never match it: the order waits until it expires. Two reasonable rules
contradicted each other. Limiting coupons to 90% resolves it; supporting free orders would need an explicit path that
marks them paid without a payment.

---

## 17.5 Rules in the database

🟡 **Important**

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> paid
    pending --> cancelled
    paid --> shipped
    paid --> cancelled
    shipped --> delivered
```

```sql
CREATE FUNCTION check_order_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT (OLD.status, NEW.status) IN (
        ('pending', 'paid'), ('pending', 'cancelled'), ('paid', 'shipped'),
        ('paid', 'cancelled'), ('shipped', 'delivered')) THEN
        RAISE EXCEPTION 'order % cannot go from % to %', OLD.id, OLD.status, NEW.status
            USING ERRCODE = 'check_violation', CONSTRAINT = 'orders_status_transition';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER orders_status_check BEFORE UPDATE OF status ON orders
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION check_order_status();
```

A second trigger records each change in `order_events`:

```text
 order_id | old_status | new_status
----------+------------+------------
        1 |            | pending
        1 | pending    | paid
```

### The invariant view

Constraints see one row (or one key). Rules that span tables become a view that must always be **empty**:

```sql
-- Must always return zero rows. Run it in tests and as a nightly job.
CREATE VIEW invariant_violations AS
SELECT 'reserved <> pending orders' AS problem, i.variant_id AS id
FROM inventory i
LEFT JOIN (SELECT oi.variant_id, sum(oi.quantity) AS qty
           FROM order_items oi JOIN orders o ON o.id = oi.order_id
           WHERE o.status = 'pending' GROUP BY 1) p USING (variant_id)
WHERE i.reserved <> coalesce(p.qty, 0)
UNION ALL
SELECT 'on_hand <> stock ledger', i.variant_id
FROM inventory i
LEFT JOIN (SELECT variant_id, sum(delta) AS qty FROM stock_movements GROUP BY 1) m USING (variant_id)
WHERE i.on_hand <> coalesce(m.qty, 0)
UNION ALL
SELECT 'subtotal <> sum of lines', o.id
FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id
GROUP BY o.id HAVING o.subtotal <> coalesce(sum(oi.line_total), 0)
UNION ALL
SELECT 'coupon count <> redemptions', c.id
FROM coupons c LEFT JOIN coupon_redemptions r ON r.coupon_id = c.id
GROUP BY c.id HAVING c.used_count <> count(r.order_id)
UNION ALL
SELECT 'paid order without accepted payment', o.id
FROM orders o
WHERE o.status IN ('paid', 'shipped', 'delivered') AND o.idempotency_key NOT LIKE 'seed-%'
  AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'accepted');
```

The tests query it after **every** test; in production, run it as a nightly job and alert on any row (chapter 16).

---

## 17.6 Checkout

🟢 **Essential**

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant P as PostgreSQL
    C->>A: POST /checkout + Idempotency-Key
    A->>P: BEGIN, lock the customer row
    A->>P: order with this key already there?
    A->>P: read cart, lock cart lines + stock (variant order)
    A->>P: compute subtotal, use coupon
    A->>P: insert order + lines, reserve stock, clear those cart lines
    A->>P: insert outbox message, COMMIT
    A-->>C: 201 (or 200 for a retry)
```

```ts
export async function checkout(customerId: number, key: string, input: Checkout) {
  const hash = createHash('sha256').update(JSON.stringify([input.addressId, input.coupon ?? null])).digest('hex');
  return tx(async (c) => {
    // 1. One checkout at a time per customer: protects the cart and the idempotency key.
    const cust = await c.query('SELECT id FROM customers WHERE id = $1 FOR NO KEY UPDATE', [customerId]);
    if (!cust.rowCount) throw new HttpError(401, 'Unknown customer.');

    // 2. Same key again: return the first result instead of ordering twice.
    const { rows: [prev] } = await c.query(
      'SELECT id, request_hash FROM orders WHERE customer_id = $1 AND idempotency_key = $2', [customerId, key]);
    if (prev) {
      if (prev.request_hash !== hash) throw new HttpError(422, 'Idempotency key was used for a different request.');
      return { created: false, order: await getOrder(prev.id, customerId, c) };
    }

    const { rows: [addr] } = await c.query(
      'SELECT line1, city, postal_code, country FROM addresses WHERE id = $1 AND customer_id = $2', [input.addressId, customerId]);
    if (!addr) throw new HttpError(422, 'Address not found.');

    // 3. Read the cart ONCE, locking cart lines and stock rows in variant order. Everything below uses these
    //    values, so a concurrent cart edit or price change cannot separate what is charged from what is sold.
    const { rows: lines } = await c.query(
      `SELECT ci.variant_id, ci.quantity, v.sku, p.name || ' - ' || v.title AS name, v.price, p.status,
              i.on_hand - i.reserved AS available
       FROM cart_items ci JOIN inventory i ON i.variant_id = ci.variant_id
       JOIN variants v ON v.id = ci.variant_id JOIN products p ON p.id = v.product_id
       WHERE ci.customer_id = $1 ORDER BY ci.variant_id FOR UPDATE OF ci, i`, [customerId]);
    if (!lines.length) throw new HttpError(409, 'The cart is empty.');
    const bad = lines.filter((l) => l.status !== 'active' || l.available < l.quantity);
    if (bad.length) {
      throw new HttpError(409, 'Some items are not available.',
        bad.map((l) => ({ variantId: l.variant_id, requested: l.quantity, available: Math.max(0, l.available) })));
    }
    const ids = lines.map((l) => l.variant_id), qty = lines.map((l) => l.quantity), prices = lines.map((l) => l.price);

    // 4. Money is computed by PostgreSQL in numeric, never in JavaScript floats.
    const { rows: [{ subtotal }] } = await c.query(
      'SELECT sum(price * qty) AS subtotal FROM unnest($1::numeric[], $2::int[]) AS t(price, qty)', [prices, qty]);
    let coupon: { id: number; percent_off: number } | undefined;
    if (input.coupon) {
      ({ rows: [coupon] } = await c.query(
        `UPDATE coupons SET used_count = used_count + 1
         WHERE code = $1 AND valid @> now() AND min_subtotal <= $2 AND used_count < max_uses
         RETURNING id, percent_off`, [input.coupon, subtotal]));
      if (!coupon) throw new HttpError(409, 'Coupon is not valid for this order.');
    }
    const { rows: [{ id }] } = await c.query(
      `INSERT INTO orders (customer_id, coupon_id, subtotal, discount, shipping, shipping_address, idempotency_key, request_hash)
       VALUES ($1, $2, $3::numeric, round($3::numeric * $4::int / 100, 2),
               CASE WHEN $3::numeric >= 100 THEN 0 ELSE 5.00 END, $5, $6, $7) RETURNING id`,
      [customerId, coupon?.id ?? null, subtotal, coupon?.percent_off ?? 0, addr, key, hash]);
    if (coupon) {
      await c.query('INSERT INTO coupon_redemptions (coupon_id, customer_id, order_id) VALUES ($1, $2, $3)', [coupon.id, customerId, id]);
    }

    // 5. Write the order lines, reserve stock, remove exactly the lines that were bought, announce the order.
    await c.query(
      `INSERT INTO order_items (order_id, variant_id, sku, name, unit_price, quantity)
       SELECT $1, * FROM unnest($2::bigint[], $3::text[], $4::text[], $5::numeric[], $6::int[])`,
      [id, ids, lines.map((l) => l.sku), lines.map((l) => l.name), prices, qty]);
    await c.query(
      `UPDATE inventory i SET reserved = i.reserved + oi.quantity
       FROM order_items oi WHERE oi.order_id = $1 AND i.variant_id = oi.variant_id`, [id]);
    await c.query('DELETE FROM cart_items WHERE customer_id = $1 AND variant_id = ANY($2)', [customerId, ids]);
    await emit(c, 'order.placed', { orderId: id });
    return { created: true, order: await getOrder(id, customerId, c) };
  });
}
```

```text
POST /checkout   Idempotency-Key: demo-key-1   {"addressId":1,"coupon":"WELCOME10"}
{"id":1,"status":"pending","subtotal":"179.98","discount":"18.00","shipping":"0.00","total":"161.98",...}
```

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Technique                   │ Problem it solves                    │
╞═════════════════════════════╪══════════════════════════════════════╡
│ Lock the customer row first │ Two checkouts of one customer run    │
│                             │ one after the other                  │
├─────────────────────────────┼──────────────────────────────────────┤
│ Idempotency key + request   │ Retry returns the first order; a     │
│ hash                        │ different request is refused (422)   │
├─────────────────────────────┼──────────────────────────────────────┤
│ FOR UPDATE OF ci, i ORDER   │ No overselling; consistent lock      │
│ BY variant                  │ order avoids deadlocks               │
├─────────────────────────────┼──────────────────────────────────────┤
│ Cart read once              │ Charged items = ordered items        │
├─────────────────────────────┼──────────────────────────────────────┤
│ UPDATE coupons ... WHERE    │ Check and use are one atomic step    │
│ used_count < max_uses       │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Copy via unnest()           │ One INSERT, whatever the cart size   │
├─────────────────────────────┼──────────────────────────────────────┤
│ Outbox row in the same      │ The message exists exactly if the    │
│ transaction                 │ order does                           │
└─────────────────────────────┴──────────────────────────────────────┘
```

### 🐛 Real bug: charged for one set of items, shipped another

The first version locked the stock rows, but re-read `cart_items` in each step: once for the subtotal, once to copy
the lines. Under READ COMMITTED every statement has a **new snapshot** (chapter 9.11). All 18 tests passed. Then a test
held the coupon row locked so that a checkout stopped halfway, and edited the cart meanwhile:

```text
 id | subtotal | discount |             items
----+----------+----------+-------------------------------
 50 |   108.99 |    10.90 | KB-BRN x5, KB-RED x1, TS-S x1
```

Five keyboards at 89.99 and another at 94.99, for a subtotal of 108.99. The invariant view reported
`subtotal <> sum of lines`. Locking the customer row did not help, because editing the cart does not lock it. The fix
reads the cart **once**, locks those lines, uses those values everywhere, and deletes only the lines that were bought:
an item added during checkout simply stays in the cart.

> **Lesson:** in READ COMMITTED, a transaction is not a frozen view of the database. Values used in several
> statements must be read once, or locked.

---

## 17.7 Payments, cancellation and expiry

🟢 **Essential**

Payment providers deliver webhooks **at least once**, late, and in any order. So the handler must accept duplicates
and money it should not keep:

```ts
/** Called for each payment webhook. The provider may deliver the same event several times. */
export async function recordPayment(e: { eventId: string; orderId: number; amount: string }) {
  return tx(async (c) => {
    const o = await lockOrder(c, e.orderId, e.amount);
    if (!o) throw new HttpError(404, 'Order not found.');
    const reason = o.status === 'pending'
      ? (o.amount_ok ? null : 'wrong amount')
      : `order is ${o.status}`;
    const { rowCount } = await c.query(
      `INSERT INTO payments (order_id, event_id, amount, status, reason) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (event_id) DO NOTHING`, [o.id, e.eventId, e.amount, reason ? 'refund_due' : 'accepted', reason]);
    if (!rowCount) return 'duplicate';
    if (reason) {                                    // money arrived that we must not keep
      await emit(c, 'refund.requested', { orderId: o.id, eventId: e.eventId, amount: e.amount, reason });
      return 'refund_due';
    }
    await lockStock(c, o.id);
    await c.query(
      `UPDATE inventory i SET on_hand = i.on_hand - oi.quantity, reserved = i.reserved - oi.quantity
       FROM order_items oi WHERE oi.order_id = $1 AND i.variant_id = oi.variant_id`, [o.id]);
    await c.query(
      `INSERT INTO stock_movements (variant_id, order_id, delta, reason)
       SELECT variant_id, order_id, -quantity, 'sale' FROM order_items WHERE order_id = $1`, [o.id]);
    await c.query(`UPDATE orders SET status = 'paid' WHERE id = $1`, [o.id]);
    await emit(c, 'order.paid', { orderId: o.id });
    return 'accepted';
  });
}
```

```text
{"result":"accepted"}
{"result":"duplicate"}          <- the same event again
```

```text
┌─────────────────────────────────────┬──────────────────────────────┐
│ Situation                           │ Result                       │
╞═════════════════════════════════════╪══════════════════════════════╡
│ First payment, right amount, order  │ accepted: stock leaves,      │
│ pending                             │ order paid                   │
├─────────────────────────────────────┼──────────────────────────────┤
│ Same event again                    │ duplicate: nothing happens   │
├─────────────────────────────────────┼──────────────────────────────┤
│ Second, different payment           │ refund_due                   │
├─────────────────────────────────────┼──────────────────────────────┤
│ Wrong amount                        │ refund_due, order stays      │
│                                     │ pending                      │
├─────────────────────────────────────┼──────────────────────────────┤
│ Order already cancelled or expired  │ refund_due                   │
├─────────────────────────────────────┼──────────────────────────────┤
│ Bad signature                       │ 401, nothing recorded        │
└─────────────────────────────────────┴──────────────────────────────┘
```

The route verifies an HMAC signature over the **raw bytes** with `timingSafeEqual`, so it is registered before
`express.json()`.

Payment and cancellation both lock the **order row** first, so they cannot interleave. The test races them 20 times
per run; both orders of events occur, and exactly one refund is requested each time:

```text
race outcomes { accepted: 3, refund_due: 17 }
```

(`accepted`: paid first, then cancelled and refunded. `refund_due`: cancelled first. The ratio varies by run.)

### Expiring unpaid orders

Reserved stock must not be held forever. Any number of workers can run this; `SKIP LOCKED` (chapter 9.15) gives each a
different order:

```ts
/** Cancels unpaid, expired orders one per transaction. Safe to run in several processes. */
export async function expireOrders(max = 100): Promise<number> {
  let n = 0;
  while (n < max) {
    const found = await tx(async (c) => {
      const { rows: [o] } = await c.query(
        `SELECT id, status, coupon_id FROM orders WHERE status = 'pending' AND expires_at < now()
         ORDER BY expires_at LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!o) return false;
      await cancelLocked(c, o);
      return true;
    });
    if (!found) break;
    n++;
  }
  return n;
}
```

---

## 17.8 The outbox and the worker

🟡 **Important**

Sending an email inside the transaction is wrong (it cannot be rolled back, and locks stay held); sending it after
`COMMIT` is wrong too (a crash in between loses it). The **transactional outbox** stores the message in the same
transaction, and a worker delivers it later:

```ts
/** Claim messages with a lease, deliver OUTSIDE any transaction, then mark them. At-least-once delivery:
 *  a crash after deliver() means a second delivery, so receivers deduplicate on message id. */
export async function processOutbox(deliver: (m: Message) => Promise<void>, limit = 20, leaseSeconds = 30): Promise<number> {
  const { rows } = await pool.query<Message>(
    `UPDATE outbox SET locked_until = now() + make_interval(secs => $2), attempts = attempts + 1
     WHERE id IN (SELECT id FROM outbox WHERE processed_at IS NULL AND locked_until < now()
                  ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING id, topic, payload, attempts`, [limit, leaseSeconds]);
  let done = 0;
  for (const m of rows) {
    try {
      await deliver(m);
      await pool.query('UPDATE outbox SET processed_at = now() WHERE id = $1 AND attempts = $2', [m.id, m.attempts]);
      done++;
    } catch (e) { console.error(`[outbox] message ${m.id} failed, retried after the lease`, (e as Error).message); }
  }
  return done;
}
```

```text
deliver 1 order.placed { orderId: 1 }
deliver 2 order.paid { orderId: 1 }
```

The worker claims messages with a **lease** and delivers outside any transaction. Delivery is **at least once**: after
a crash the lease expires and the message is sent again, so receivers deduplicate by message id.

---

## 17.9 Indexes: measured, not guessed

🟢 **Essential**

With 300,000 orders, 750,080 order lines and 20,000 products (`db/load-test.sql`, 257 MB), seven indexes were planned.
Medians of 7 runs, warm cache, on one development machine:

```text
┌──────────────────────────────┬──────────┬───────┬──────────────────┐
│ Query                        │ Without  │ With  │ Verdict          │
╞══════════════════════════════╪══════════╪═══════╪══════════════════╡
│ Expiry worker (partial       │ 35.6 ms  │ 0.05  │ Keep (8 kB!)     │
│ index)                       │          │ ms    │                  │
├──────────────────────────────┼──────────┼───────┼──────────────────┤
│ Search a specific product    │ 16.9 ms  │ 0.42  │ Keep             │
│ (GIN + trigram)              │          │ ms    │                  │
├──────────────────────────────┼──────────┼───────┼──────────────────┤
│ Units sold of one variant    │ 25.9 ms  │ 0.13  │ Keep             │
│                              │          │ ms    │                  │
├──────────────────────────────┼──────────┼───────┼──────────────────┤
│ One day of sales (placed_at) │ 33.7 ms  │ 3.5   │ Keep             │
│                              │          │ ms    │                  │
├──────────────────────────────┼──────────┼───────┼──────────────────┤
│ One month of sales           │ 48.8 ms  │ 69.2  │ Slower!          │
│ (placed_at)                  │          │ ms    │                  │
├──────────────────────────────┼──────────┼───────┼──────────────────┤
│ My orders (customer_id, id)  │ 0.11 ms  │ 0.10  │ Drop: 9 MB for   │
│                              │          │ ms    │ nothing          │
├──────────────────────────────┼──────────┼───────┼──────────────────┤
│ Category page (category_id,  │ 35.5 ms  │ 35.6  │ Drop: never used │
│ id)                          │          │ ms    │                  │
├──────────────────────────────┼──────────┼───────┼──────────────────┤
│ Search a common word         │ 0.98 ms  │ 1.00  │ Index not used,  │
│                              │          │ ms    │ not needed       │
└──────────────────────────────┴──────────┴───────┴──────────────────┘
```

- **My orders:** the unique constraint `(customer_id, idempotency_key)` already finds a customer's few orders. (A customer
  with very many orders would change that verdict.)
- **One month:** the planner chose the index although reading the table was faster here. With the default
  `random_page_cost` and 24,000 rows, its estimate was off. The index stays for short periods; months of history
  belong in a summary table (chapter 12.11).
- **Common word:** walking the primary key backwards finds 21 matches almost at once.

### The slow query was the problem, not the index

The category page ignored its index. The plan shows why:

```text
 ->  Nested Loop Semi Join  (cost=96.90..334901.08 rows=10002 width=8) (actual rows=21 loops=1)
       Join Filter: (p.category_id = tree.id)
       ->  Index Scan Backward using products_pkey on products p  (actual rows=4125 loops=1)
       ->  Materialize  (cost=96.61..147.38 rows=2031 width=4) (actual rows=1 loops=4125)
```

The planner guesses 2,031 categories from the recursive CTE; there is 1. Changing `category_id IN (WITH RECURSIVE ...)`
to `category_id = ANY (ARRAY(WITH RECURSIVE ...))` computes the list once and filters with it: **48.3 → 3.9 ms**, with
no new index. The final index file:

```sql
-- Each index serves a measured query (chapter 17.9). Keys and unique constraints already cover the rest.
CREATE INDEX orders_expiring_idx    ON orders (expires_at) WHERE status = 'pending';              -- expiry worker
CREATE INDEX orders_placed_at_idx   ON orders (placed_at);                                        -- reports on short periods
CREATE INDEX order_items_variant_idx ON order_items (variant_id);                                 -- reviews, invariants
CREATE INDEX products_search_idx    ON products USING gin (search);                               -- full-text search
CREATE INDEX products_name_trgm_idx ON products USING gin (name public.gin_trgm_ops);             -- name ILIKE '%...%'
```

---

## 17.10 Catalog queries and reports

🟡 **Important**

Search combines full-text (word forms: "keyboards" finds "Keyboard") with `ILIKE` (parts of words), and every value is
a parameter:

```ts
/** Active products, newest first; optional full-text search and category (including its subcategories). */
export async function listProducts(o: { q?: string; category?: string; before?: number; limit: number }) {
  const where = [`p.status = 'active'`];
  const params: unknown[] = [];
  const add = (v: unknown) => `$${params.push(v)}`;
  if (o.q) {
    const ts = add(o.q), like = add('%' + likeEscape(o.q) + '%');
    where.push(`(p.search @@ websearch_to_tsquery('english', ${ts}) OR p.name ILIKE ${like})`);
  }
  if (o.category) {
    where.push(`p.category_id = ANY (ARRAY(
      WITH RECURSIVE tree AS (
        SELECT id FROM categories WHERE slug = ${add(o.category)}
        UNION SELECT c.id FROM categories c JOIN tree t ON c.parent_id = t.id)
      SELECT id FROM tree))`);      // ARRAY: 12x faster than IN here (17.9)
  }
  if (o.before) where.push(`p.id < ${add(o.before)}`);
  const { rows } = await pool.query(
    `SELECT p.id, p.name, v.from_price AS "fromPrice", v.in_stock AS "inStock"
     FROM products p
     CROSS JOIN LATERAL (
       SELECT min(v.price) AS from_price, bool_or(i.on_hand > i.reserved) AS in_stock
       FROM variants v JOIN inventory i ON i.variant_id = v.id WHERE v.product_id = p.id) v
     WHERE ${where.join(' AND ')}
     ORDER BY p.id DESC LIMIT ${add(o.limit + 1)}`, params);
  const items = rows.slice(0, o.limit);
  return { items, next: rows.length > o.limit ? items.at(-1).id : null };
}
```

A review is allowed only for a delivered product; the check and the write are one statement:

```ts
/** Only customers who received the product may review it. The check and the write are one statement. */
export async function review(productId: number, customerId: number, rating: number, body: string) {
  const { rowCount } = await pool.query(
    `INSERT INTO reviews (product_id, customer_id, rating, body)
     SELECT $1, $2, $3, $4
     WHERE EXISTS (SELECT 1 FROM orders o JOIN order_items oi ON oi.order_id = o.id
                   JOIN variants v ON v.id = oi.variant_id
                   WHERE o.customer_id = $2 AND v.product_id = $1 AND o.status = 'delivered')
     ON CONFLICT (product_id, customer_id) DO UPDATE SET rating = EXCLUDED.rating, body = EXCLUDED.body`,
    [productId, customerId, rating, body]);
  if (!rowCount) throw new HttpError(403, 'Only customers who received this product can review it.');
}
```

### Reports

[db/reports.sql](examples/17-ecommerce/db/reports.sql) uses window functions, a recursive CTE and conditional grouping
(chapters 6-7). On the generated data:

```text
1. Monthly revenue, change against the previous month, running total
  month  | orders |   revenue   | change_pct | running_total
---------+--------+-------------+------------+---------------
 2026-11 |  23621 | 18469133.68 |       -7.9 |  235508685.77
 2026-10 |  25397 | 20054019.76 |        3.8 |  217039552.09
 2026-09 |  24673 | 19320023.53 |       -3.8 |  196985532.33
 2026-08 |  25482 | 20083192.23 |        0.3 |  177665508.80

2. Best sellers of November 2026 per top-level category
     top     | rank |        name        | units |  revenue
-------------+------+--------------------+-------+-----------
 Clothing    |    1 | Heavy Bottle 3     |   204 |  56301.96
 Clothing    |    2 | Compact Backpack 2 |   200 |  47853.00
 Electronics |    1 | Blue Chair 1       |   680 | 137397.20
 Electronics |    2 | Classic Speaker 11 |    91 |  24806.09

3. Repeat customers: how many ordered once, 2-5 times, more
 orders | customers | pct
--------+-----------+------
 1      |       743 |  1.5
 2-5    |     21458 | 43.0
 6+     |     27676 | 55.5

4. Selling fast, nearly sold out (30 days before 2026-11-30)
  sku   | available | sold_30d
--------+-----------+----------
 L-10-1 |        28 |      133
 L-16-1 |        42 |      111
 L-41-1 |        17 |       50
```

The months are UTC months: `date_trunc('month', placed_at, 'UTC')` makes the result independent of the session's time
zone.

---

## 17.11 Least privilege

🟡 **Important**

The API never connects as the owner. Column-level grants limit even its `UPDATE`s:

```sql
GRANT USAGE ON SCHEMA shop TO shop_api;
GRANT SELECT ON ALL TABLES IN SCHEMA shop TO shop_api;
GRANT INSERT, UPDATE, DELETE ON shop.cart_items TO shop_api;
GRANT INSERT ON shop.orders, shop.order_items, shop.order_events, shop.payments, shop.stock_movements, shop.outbox TO shop_api;
GRANT INSERT, DELETE ON shop.coupon_redemptions TO shop_api;
GRANT INSERT, UPDATE (rating, body) ON shop.reviews TO shop_api;
GRANT UPDATE (status) ON shop.orders TO shop_api;
GRANT UPDATE (on_hand, reserved) ON shop.inventory TO shop_api;
GRANT UPDATE (used_count) ON shop.coupons TO shop_api;
GRANT UPDATE (attempts, locked_until, processed_at) ON shop.outbox TO shop_api;
GRANT UPDATE (full_name) ON shop.customers TO shop_api;    -- also what allows SELECT ... FOR UPDATE
```

So a bug or an injection in the API cannot edit or delete payments, ledgers or order amounts. (It could still set a
legal order status or change stock numbers, which the invariant view would report.) From the tests, as `shop_api`:

```text
DROP TABLE orders                          42501 insufficient_privilege
DELETE FROM payments                       42501
UPDATE stock_movements SET delta = 1       42501
UPDATE orders SET subtotal = 0             42501
UPDATE inventory SET reserved = on_hand+1  23514 check_violation
```

`SELECT ... FOR UPDATE` needs the `UPDATE` privilege on at least one column, which is why `customers` has one.

---

## 17.12 Testing, and testing the tests

🟡 **Important**

The 20 tests use real HTTP, a real database and the restricted role. Two patterns matter most:

1. **Check the invariants after every test**, not only the response.
2. **Make concurrency deterministic.** `Promise.all` alone may run requests one after the other. Hold a lock, wait until
   the requests are really blocked, then release it:

```ts
test('idempotency: 5 simultaneous retries create one order; changed body is refused', async () => {
  await put(2, 3, 1); const key = randomUUID();
  const blocker = await owner.connect();                          // hold the stock row until all 5 really wait
  await blocker.query('BEGIN'); await blocker.query('SELECT 1 FROM inventory WHERE variant_id = 3 FOR UPDATE');
  const all = Promise.all(Array.from({ length: 5 }, () => checkout(2, key)));
  while (await count(`pg_stat_activity WHERE wait_event_type = 'Lock'`) < 5) { /* wait */ }
  await blocker.query('COMMIT'); blocker.release();
  const rs = await all;
  assert.deepEqual(tally(rs.map((r) => r.status)), { 200: 4, 201: 1 });
  assert.equal(new Set(rs.map((r) => r.body.id)).size, 1);
  assert.equal((await checkout(2, key, { coupon: 'WELCOME10' })).status, 422);
});
```

### Mutation testing: remove a safeguard, expect a failure

Passing tests prove little if they cannot fail. Each safeguard was removed in a copy of the project and the suite run.
In the first round, **16 of 22** mutants were caught. The six survivors were the interesting part:

```text
┌───────────────────┬──────────────────────────┬─────────────────────┐
│ Survivor          │ Explanation              │ Action              │
╞═══════════════════╪══════════════════════════╪═════════════════════╡
│ Customer lock in  │ The 5 "simultaneous"     │ Deterministic test: │
│ checkout          │ requests did not really  │ now caught          │
│                   │ overlap                  │                     │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Availability      │ CHECK constraint still   │ Test now asserts    │
│ check             │ refused the order        │ the error details   │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Coupon limit in   │ CHECK constraint is a    │ Removing both is    │
│ WHERE             │ second layer             │ caught              │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Owner check on    │ Reading the order back   │ Removing both is    │
│ cancel            │ fails and rolls back     │ caught              │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Webhook ON        │ Mutant too weak (still   │ Removing the clause │
│ CONFLICT target   │ deduplicated)            │ is caught           │
├───────────────────┼──────────────────────────┼─────────────────────┤
│ Lock ORDER BY     │ Retry hides deadlocks;   │ Breaking both is    │
│                   │ order was natural        │ caught              │
└───────────────────┴──────────────────────────┴─────────────────────┘
```

A survivor means a weak test, a redundant safeguard, or a weak mutant. Redundancy is fine when it is deliberate
(defense in depth); it should never be a surprise.

Other bugs this review found: a NUL character (`%00`) in the search or a review returned 500 instead of 400
(SQLSTATE 22021), and a webhook amount of `0` was not validated.

---

## 17.13 Before production

🟡 **Important**

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Missing on purpose       │ What to add                             │
╞══════════════════════════╪═════════════════════════════════════════╡
│ Authentication           │ x-customer-id is a lab placeholder: use │
│                          │ verified sessions or JWTs               │
├──────────────────────────┼─────────────────────────────────────────┤
│ Rate limiting, CORS,     │ Express middleware or API gateway       │
│ security headers         │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Real payments and        │ Provider SDK; a consumer for            │
│ refunds                  │ refund.requested that updates payments  │
├──────────────────────────┼─────────────────────────────────────────┤
│ Taxes, several           │ Extend the model; never mix currencies  │
│ currencies, partial      │ in one sum                              │
│ refunds                  │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Migrations               │ Versioned files instead of              │
│                          │ drop-and-recreate (chapter 14)          │
├──────────────────────────┼─────────────────────────────────────────┤
│ Pooling, replicas,       │ Chapters 15-16                          │
│ backups, alerts          │                                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Retention                │ Delete delivered outbox rows; partition │
│                          │ order_events and stock_movements when   │
│                          │ large                                   │
└──────────────────────────┴─────────────────────────────────────────┘
```

---

## Common mistakes

```text
┌───────────────────────┬─────────────────────┬──────────────────────┐
│ Mistake               │ Consequence         │ Fix                  │
╞═══════════════════════╪═════════════════════╪══════════════════════╡
│ Reading the cart in   │ Charged and shipped │ Read once, lock,     │
│ several statements    │ items differ        │ reuse                │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Read stock, check in  │ Overselling         │ Row lock or atomic   │
│ JS, write back        │                     │ UPDATE + CHECK       │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Checkout without      │ Double orders on    │ Unique key + stored  │
│ idempotency key       │ retry               │ request hash         │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Trusting webhooks     │ Forged or repeated  │ Signature, unique    │
│                       │ payments            │ event id, amount     │
│                       │                     │ check                │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Email or HTTP call    │ Long locks, wrong   │ Transactional outbox │
│ inside the            │ emails after        │                      │
│ transaction           │ rollback            │                      │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Order lines that join │ History changes     │ Copy name and price  │
│ to the current price  │ with the catalog    │                      │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Indexing by intuition │ 9 MB indexes nobody │ Measure before and   │
│                       │ uses                │ after                │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ API connected as      │ One bug can rewrite │ Restricted role,     │
│ owner                 │ history             │ column grants        │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Promise.all as a      │ Passes without      │ Force the overlap    │
│ concurrency test      │ overlap             │ with locks           │
├───────────────────────┼─────────────────────┼──────────────────────┤
│ Only testing the      │ Safeguards silently │ Mutation testing     │
│ happy path            │ useless             │                      │
└───────────────────────┴─────────────────────┴──────────────────────┘
```

---

## Best practices

1. **Write the invariants first**; give each one a constraint, a lock or a check.
2. **Use constraints as the last line of defense** even when the API checks too.
3. **Lock in one global order** (here: order, stock by variant, coupon) and retry deadlocks.
4. **Keep history immutable**: copies in orders, append-only ledgers, event tables.
5. **Make every external trigger idempotent**: checkouts, webhooks, workers, messages.
6. **Let the database do money arithmetic** in `numeric`.
7. **Measure indexes at realistic volume**, and fix the query before adding one.
8. **Test as the production role**, check invariants after each test, and break your own safeguards.

---

## Key takeaways

- Invariants, not features, decide how concurrent code must be written.
- A READ COMMITTED transaction sees new data in every statement: an order was charged 108.99 for six keyboards
  and a T-shirt.
- Row locks plus `CHECK` sold exactly 2 of 2 monitors to 8 simultaneous customers.
- Idempotency keys and unique event ids turn retries into harmless repeats.
- Reservation (`reserved`) separates "promised" from "gone" (`on_hand`), and a ledger explains every change.
- The outbox makes messages as reliable as the data they describe.
- Of seven planned indexes, two were useless, and one helps days but hurts months; a rewritten query gave 12x for free.
- 18 passing tests missed a serious bug; a deterministic concurrency test, an invariant view and mutation testing
  found what they could not.

---

## Practical exercise

1. **Restock.** Write `restock(variant, quantity)` that keeps stock and ledger consistent in one statement, and rejects
   non-positive quantities. Show that a direct `UPDATE inventory` is detected.
2. **Price history.** Record every price change (old, new, who, when), but nothing when the price stays the same.
3. **Explain.** Why does checkout lock the customer row although the cart lines and stock rows are locked anyway?
4. **Explain.** Two webhooks with **different** event ids arrive at the same moment for one order. Which mechanisms ensure
   that only one is accepted?

<details>
<summary><strong>Show solutions</strong></summary>

**1.** Both writes happen in one statement, so they succeed or fail together:

```sql
CREATE FUNCTION restock(p_variant bigint, p_qty int) RETURNS int LANGUAGE sql AS $$
    WITH m AS (INSERT INTO stock_movements (variant_id, delta, reason)
               SELECT p_variant, p_qty, 'restock' WHERE p_qty > 0 RETURNING variant_id, delta)
    UPDATE inventory i SET on_hand = i.on_hand + m.delta FROM m WHERE i.variant_id = m.variant_id
    RETURNING i.on_hand
$$;
```

```text
on_hand before: 2      restock(4, 10) -> 12      restock(4, -5) -> no change (NULL)
UPDATE inventory SET on_hand = on_hand + 5 WHERE variant_id = 4;
SELECT * FROM invariant_violations;
         problem         | id
-------------------------+----
 on_hand <> stock ledger |  4
```

**2.**

```sql
CREATE TABLE price_history (
    variant_id bigint NOT NULL REFERENCES variants, old_price numeric(12,2) NOT NULL,
    new_price numeric(12,2) NOT NULL, changed_by text NOT NULL DEFAULT session_user,
    at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE FUNCTION log_price() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO shop.price_history (variant_id, old_price, new_price) VALUES (NEW.id, OLD.price, NEW.price);
    RETURN NULL;
END $$;
CREATE TRIGGER variants_log_price AFTER UPDATE OF price ON variants
    FOR EACH ROW WHEN (OLD.price IS DISTINCT FROM NEW.price) EXECUTE FUNCTION log_price();
```

```text
-- price set to 99.99 twice: one row
 variant_id | old_price | new_price
------------+-----------+-----------
          1 |     89.99 |     99.99
```

**3.** For the **idempotency check**. Without it, five retries all find no order with that key, then wait for the cart
lines. The first one commits; the others find an empty cart and answer 409 "The cart is empty." for a checkout that
succeeded. With the lock, they run one after the other and return the existing order (200).

**4.** Both lock the order row (`FOR UPDATE`), so the second waits, then sees `status = 'paid'` and records `refund_due`.
Behind that stands the partial unique index `payments_one_accepted`, which refuses a second accepted payment even if
the lock were missing, and the status trigger, which has no `paid` to `paid` path.

</details>

---

## Related files

- Previous: [16-Backup-Security-and-Monitoring.md](16-Backup-Security-and-Monitoring.md)
- Next: [18-PostgreSQL-Cheat-Sheet.md](18-PostgreSQL-Cheat-Sheet.md)
- The project: [examples/17-ecommerce/](examples/17-ecommerce/)
- Lost updates, SKIP LOCKED, outbox: [09-Transactions.md](09-Transactions.md)
- EXPLAIN and summary tables: [12-Query-Optimization.md](12-Query-Optimization.md)
- Pools, error mapping, API structure: [13-PostgreSQL-with-Node.js.md](13-PostgreSQL-with-Node.js.md)
- Roles and pooling: [15-Production-Database-Engineering.md](15-Production-Database-Engineering.md)

**Sources**

- Transaction isolation — <https://www.postgresql.org/docs/17/transaction-iso.html>
- Explicit locking — <https://www.postgresql.org/docs/17/explicit-locking.html>
- SELECT (FOR UPDATE, SKIP LOCKED) — <https://www.postgresql.org/docs/17/sql-select.html>
- Full text search — <https://www.postgresql.org/docs/17/textsearch.html>
- pg_trgm — <https://www.postgresql.org/docs/17/pgtrgm.html>
- Recursive queries — <https://www.postgresql.org/docs/17/queries-with.html>
