// Integration tests through HTTP, logged in as the restricted role shop_api.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { app } from '../src/app.js';
import { config, pool } from '../src/db.js';
import { expireOrders } from '../src/orders.js';
import { processOutbox } from '../src/outbox.js';

const owner = new pg.Pool({ connectionString: process.env.OWNER_URL, options: '-c search_path=shop,public' });
let base = ''; let server: ReturnType<typeof app.listen>;
before(async () => { server = app.listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`; });
after(async () => { await new Promise((r) => server.close(r)); await pool.end(); await owner.end(); });
// After EVERY test the books must balance.
afterEach(async () => assert.deepEqual((await owner.query('SELECT * FROM invariant_violations')).rows, []));

async function call(method: string, path: string, who?: number, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(who ? { 'x-customer-id': String(who) } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : undefined };
}
const put = (who: number, variant: number, quantity: number) => call('PUT', `/cart/${variant}`, who, { quantity });
const checkout = (who: number, key = randomUUID() as string, extra = {}) =>
  call('POST', '/checkout', who, { addressId: who, ...extra }, { 'idempotency-key': key });
const order = async (who: number, variant: number, qty = 1, extra = {}) => { await put(who, variant, qty); return checkout(who, undefined, extra); };
async function pay(orderId: number, amount: string, eventId = randomUUID() as string, secret = config.WEBHOOK_SECRET) {
  const raw = JSON.stringify({ eventId, orderId, amount });
  const r = await fetch(base + '/webhooks/payments', { method: 'POST', body: raw,
    headers: { 'content-type': 'application/json', 'x-signature': createHmac('sha256', secret).update(raw).digest('hex') } });
  return { status: r.status, body: await r.json() };
}
const stock = async (v: number) => (await owner.query('SELECT on_hand, reserved FROM inventory WHERE variant_id = $1', [v])).rows[0];
const count = async (sql: string, p: unknown[] = []) => Number((await owner.query(`SELECT count(*) AS n FROM ${sql}`, p)).rows[0].n);
const tally = (xs: unknown[]) => xs.reduce((a: Record<string, number>, x) => ({ ...a, [String(x)]: (a[String(x)] ?? 0) + 1 }), {});

test('browse: full-text search, category tree, wildcard is literal', async () => {
  assert.deepEqual((await call('GET', '/products?q=keyboards')).body.items.map((p: any) => p.id), [2, 1]);
  assert.deepEqual((await call('GET', '/products?category=electronics')).body.items.map((p: any) => p.id), [3, 2, 1]);
  assert.equal((await call('GET', '/products?q=%25')).body.items.length, 0);
  assert.equal((await call('GET', '/products/1')).body.variants[0].price, '89.99');
});
test('checkout: exact totals, stock reserved, cart emptied', async () => {
  const before = await stock(1);
  await put(1, 1, 2); await put(1, 3, 1);
  const r = await checkout(1, undefined, { coupon: 'welcome10' });
  assert.equal(r.status, 201);
  assert.deepEqual([r.body.subtotal, r.body.discount, r.body.shipping, r.body.total], ['229.48', '22.95', '0.00', '206.53']);
  assert.deepEqual(await stock(1), { on_hand: before.on_hand, reserved: before.reserved + 2 });
  assert.deepEqual((await call('GET', '/cart', 1)).body, []);
});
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
test('no overselling: 8 customers want the last 2 monitors', async () => {
  const who = [3, 4, 5, 6, 7, 8, 9, 10];
  await Promise.all(who.map((w) => put(w, 4, 1)));
  const rs = await Promise.all(who.map((w) => checkout(w)));
  assert.deepEqual(tally(rs.map((r) => r.status)), { 201: 2, 409: 6 });
  assert.deepEqual(await stock(4), { on_hand: 2, reserved: 2 });
  assert.deepEqual(rs.find((r) => r.status === 409)!.body.details, [{ variantId: 4, requested: 1, available: 0 }]);
});
test('no deadlocks surface when carts overlap in opposite order', async () => {
  const who = [11, 12, 13, 14, 15, 16];
  for (const w of who) for (const v of w % 2 ? [1, 2, 3] : [3, 2, 1]) await put(w, v, 1);
  assert.deepEqual(tally((await Promise.all(who.map((w) => checkout(w)))).map((r) => r.status)), { 201: 6 });
});
test('coupon limit: 6 customers, 3 uses', async () => {
  const who = [11, 12, 13, 14, 15, 16];
  await Promise.all(who.map((w) => put(w, 5, 1)));
  const rs = await Promise.all(who.map((w) => checkout(w, undefined, { coupon: 'FIRST3' })));
  assert.deepEqual(tally(rs.map((r) => r.status)), { 201: 3, 409: 3 });
});
test('coupons: expired refused; second use refused; cancelling gives the use back', async () => {
  assert.equal((await order(17, 1, 1, { coupon: 'OLD' })).status, 409);
  const a = await order(17, 1, 1, { coupon: 'WELCOME10' }); assert.equal(a.status, 201);
  assert.equal((await order(17, 1, 1, { coupon: 'WELCOME10' })).status, 409);
  assert.equal((await call('POST', `/orders/${a.body.id}/cancel`, 17)).status, 200);
  assert.equal((await order(17, 1, 1, { coupon: 'WELCOME10' })).status, 201);
});
test('payment webhook delivered 5 times is applied once', async () => {
  const b = await stock(3); const o = (await order(18, 3, 2)).body; const ev = randomUUID();
  const rs = await Promise.all(Array.from({ length: 5 }, () => pay(o.id, o.total, ev)));
  assert.deepEqual(tally(rs.map((r) => r.body.result)), { accepted: 1, duplicate: 4 });
  assert.deepEqual(await stock(3), { on_hand: b.on_hand - 2, reserved: b.reserved });
});
test('two different payments for one order: the second is refunded', async () => {
  const o = (await order(18, 5)).body;
  const rs = await Promise.all([pay(o.id, o.total), pay(o.id, o.total)]);
  assert.deepEqual(tally(rs.map((r) => r.body.result)), { accepted: 1, refund_due: 1 });
});
test('forged signature and wrong amount never mark an order paid', async () => {
  const o = (await order(18, 5)).body;
  assert.equal((await pay(o.id, o.total, 'x', 'wrong-secret')).status, 401);
  assert.equal((await pay(o.id, '0.01')).body.result, 'refund_due');
  assert.equal((await call('GET', `/orders/${o.id}`, 18)).body.status, 'pending');
});
test('payment racing with cancellation, 20 rounds: books always balance', async () => {
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const o = (await order(19, 6)).body;
    const [p, c] = await Promise.all([pay(o.id, o.total), call('POST', `/orders/${o.id}/cancel`, 19)]);
    assert.equal(c.status, 200);
    seen.push(p.body.result);
    assert.equal(await count(`outbox WHERE topic = 'refund.requested' AND (payload->>'orderId')::bigint = $1`, [o.id]), 1);
  }
  console.log('race outcomes', tally(seen));
});
test('expiry: 3 workers cancel each expired order exactly once', async () => {
  const ids: number[] = []; for (let i = 0; i < 6; i++) ids.push((await order(20, 6)).body.id);
  await owner.query(`UPDATE orders SET expires_at = now() - interval '1 minute' WHERE id = ANY($1)`, [ids]);
  const n = await Promise.all([expireOrders(), expireOrders(), expireOrders()]);
  assert.equal(n[0] + n[1] + n[2], 6);
  assert.equal(await count(`order_events WHERE order_id = ANY($1) AND new_status = 'cancelled'`, [ids]), 6);
});
test('late payment for a cancelled order becomes a refund', async () => {
  const o = (await order(20, 6)).body; await call('POST', `/orders/${o.id}/cancel`, 20);
  assert.equal((await pay(o.id, o.total)).body.result, 'refund_due');
});
test('outbox: 4 workers deliver each message once; a failed one is retried', async () => {
  const total = await count('outbox WHERE processed_at IS NULL'); const got: number[] = [];
  const work = async () => { while (await processOutbox(async (m) => { got.push(m.id); }, 5)); };
  await Promise.all([work(), work(), work(), work()]);
  assert.equal(got.length, total); assert.equal(new Set(got).size, total);
  await order(20, 6);
  assert.equal(await processOutbox(async () => { throw new Error('mail server down'); }, 20, 0), 0);
  assert.equal(await processOutbox(async () => {}), 1);
});
test('customers cannot see or cancel each other’s orders', async () => {
  const o = (await order(20, 6)).body;
  assert.equal((await call('GET', `/orders/${o.id}`, 1)).status, 404);
  assert.equal((await call('POST', `/orders/${o.id}/cancel`, 1)).status, 404);
});
test('reviews only after delivery; editing keeps one review', async () => {
  const o = (await order(20, 6)).body;
  assert.equal((await call('PUT', '/products/4/review', 20, { rating: 5 })).status, 403);
  await pay(o.id, o.total);
  for (const s of ['shipped', 'delivered']) await owner.query('UPDATE orders SET status = $2 WHERE id = $1', [o.id, s]);
  assert.equal((await call('PUT', '/products/4/review', 20, { rating: 5 })).status, 204);
  assert.equal((await call('PUT', '/products/4/review', 20, { rating: 3 })).status, 204);
  assert.deepEqual((await call('GET', '/products/4')).body.reviews, { count: 1, average: '3.0' });
});
test('client errors are 4xx', async () => {
  assert.equal((await call('GET', '/cart')).status, 401);
  assert.equal((await put(9999, 1, 1)).status, 401);
  assert.equal((await put(1, 9999, 1)).status, 404);
  assert.equal((await call('GET', '/products/99999999999999999999')).status, 400);
  assert.equal((await call('POST', '/checkout', 1, { addressId: 1 })).status, 400);
  assert.equal((await checkout(1, undefined, { addressId: 2 })).status, 422);
});
test('cart edited in the middle of a checkout: charged items = shipped items', async () => {
  await owner.query('DELETE FROM cart_items WHERE customer_id = 16');
  await put(16, 1, 1);
  const blocker = await owner.connect();
  await blocker.query('BEGIN');                                   // hold the coupon row: checkout stops halfway
  await blocker.query(`SELECT 1 FROM coupons WHERE code = 'WELCOME10' FOR UPDATE`);
  const pending = checkout(16, undefined, { coupon: 'WELCOME10' });
  while (!(await count(`pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'UPDATE coupons%'`))) { /* wait */ }
  const more = put(16, 1, 5), other = put(16, 2, 1);              // the customer keeps clicking
  await Promise.race([Promise.all([more, other]), new Promise((r) => setTimeout(r, 300))]);
  await blocker.query('COMMIT'); blocker.release();
  const r = await pending; await Promise.all([more, other]);
  assert.equal(r.status, 201);
  assert.equal(r.body.subtotal, '89.99');
  assert.deepEqual(r.body.items.map((i: any) => [i.sku, i.quantity]), [['KB-BRN', 1]]);
  assert.deepEqual((await call('GET', '/cart', 16)).body.map((i: any) => [i.sku, i.quantity]), [['KB-BRN', 5], ['KB-RED', 1]]);
});
test('hostile values are 4xx, not 500', async () => {
  assert.equal((await call('GET', '/products?q=%00')).status, 400);
  assert.equal((await call('PUT', '/products/4/review', 20, { rating: 5, body: '\u0000' })).status, 400);
  const o = (await order(20, 6)).body;
  assert.equal((await pay(o.id, '0')).status, 400);
});
test('database guards hold even if the API code is wrong', async () => {
  const code = (sql: string, db: pg.Pool) => db.query(sql).then(() => 'ok', (e) => e.code);
  assert.equal(await code('DROP TABLE orders', pool), '42501');
  assert.equal(await code('DELETE FROM payments', pool), '42501');
  assert.equal(await code('UPDATE stock_movements SET delta = 1', pool), '42501');
  assert.equal(await code('UPDATE orders SET subtotal = 0', pool), '42501');
  assert.equal(await code(`UPDATE orders SET status = 'pending' WHERE status = 'cancelled'`, owner), '23514');
  assert.equal(await code('UPDATE inventory SET reserved = on_hand + 1', pool), '23514');
});
