// Every multi-row lock below is taken in the same order: order -> inventory (by variant_id) -> coupon.
import { createHash } from 'node:crypto';
import type pg from 'pg';
import { pool, tx, type Db } from './db.js';
import { HttpError } from './errors.js';

const emit = (c: pg.PoolClient, topic: string, payload: object) =>
  c.query('INSERT INTO outbox (topic, payload) VALUES ($1, $2)', [topic, payload]);

export async function getOrder(id: number, customerId: number, db: Db = pool) {
  const { rows: [o] } = await db.query(
    `SELECT o.id, o.status, o.subtotal, o.discount, o.shipping, o.total, o.placed_at AS "placedAt",
            o.shipping_address AS "shippingAddress",
            (SELECT jsonb_agg(jsonb_build_object('sku', sku, 'name', name, 'quantity', quantity,
                    'unitPrice', unit_price::text, 'lineTotal', line_total::text) ORDER BY variant_id)
             FROM order_items WHERE order_id = o.id) AS items
     FROM orders o WHERE o.id = $1 AND o.customer_id = $2`, [id, customerId]);
  if (!o) throw new HttpError(404, 'Order not found.');      // also for other customers' orders
  return o;
}

export async function listOrders(customerId: number, before: number | undefined, limit: number) {
  const { rows } = await pool.query(
    `SELECT id, status, total, placed_at AS "placedAt" FROM orders
     WHERE customer_id = $1 AND ($2::bigint IS NULL OR id < $2) ORDER BY id DESC LIMIT $3`,
    [customerId, before ?? null, limit]);
  return rows;
}

export interface Checkout { addressId: number; coupon?: string }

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

const lockOrder = async (c: pg.PoolClient, id: number, amount: string | null = null) => (await c.query(
  `SELECT id, customer_id, status, coupon_id, total = $2::numeric AS amount_ok FROM orders WHERE id = $1 FOR UPDATE`,
  [id, amount])).rows[0];
const lockStock = (c: pg.PoolClient, id: number) => c.query(
  `SELECT 1 FROM inventory WHERE variant_id IN (SELECT variant_id FROM order_items WHERE order_id = $1)
   ORDER BY variant_id FOR UPDATE`, [id]);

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

/** Give everything back. The caller holds the lock on the order row. */
async function cancelLocked(c: pg.PoolClient, o: { id: number; status: string; coupon_id: number | null }) {
  if (!['pending', 'paid'].includes(o.status)) throw new HttpError(409, `Order is already ${o.status}.`);
  await lockStock(c, o.id);
  if (o.status === 'pending') {
    await c.query(
      `UPDATE inventory i SET reserved = i.reserved - oi.quantity
       FROM order_items oi WHERE oi.order_id = $1 AND i.variant_id = oi.variant_id`, [o.id]);
  } else {
    await c.query(
      `UPDATE inventory i SET on_hand = i.on_hand + oi.quantity
       FROM order_items oi WHERE oi.order_id = $1 AND i.variant_id = oi.variant_id`, [o.id]);
    await c.query(
      `INSERT INTO stock_movements (variant_id, order_id, delta, reason)
       SELECT variant_id, order_id, quantity, 'return' FROM order_items WHERE order_id = $1`, [o.id]);
    await emit(c, 'refund.requested', { orderId: o.id, reason: 'order cancelled' });
  }
  if (o.coupon_id) {
    await c.query('UPDATE coupons SET used_count = used_count - 1 WHERE id = $1', [o.coupon_id]);
    await c.query('DELETE FROM coupon_redemptions WHERE order_id = $1', [o.id]);
  }
  await c.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1`, [o.id]);
  await emit(c, 'order.cancelled', { orderId: o.id });
}

export async function cancel(id: number, customerId: number) {
  return tx(async (c) => {
    const o = await lockOrder(c, id);
    if (!o || o.customer_id !== customerId) throw new HttpError(404, 'Order not found.');
    await cancelLocked(c, o);
    return getOrder(id, customerId, c);
  });
}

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
