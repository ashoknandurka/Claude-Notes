// file: test/orders.service.test.js
// The use case through the composition root, with both storage back ends. Only the edges are replaced:
// a fixed clock, predictable ids, a recording mailer.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createContainer } from '../src/composition-root.js';
import { seed } from '../src/seed.js';

async function setup(storage, { delayMs = 0 } = {}) {
  let n = 0;
  const mail = [];
  const logs = [];
  const c = createContainer({ storage, payments: { provider: 'fake', delayMs } }, {
    clock: () => new Date('2026-12-02T10:00:00Z'),
    ids: () => `o-${++n}`,
    mailer: { send: async (to, text) => mail.push({ to, text }) },
    log: (line) => logs.push(line),
  });
  await seed(c.catalog);
  const stock = async (id) => (await c.catalog.getProducts([id])).get(id).stock;
  const settle = () => new Promise((r) => setImmediate(r));
  return { c, mail, logs, stock, settle };
}

const kb = { productId: 'kb-1', quantity: 2 };
const place = (c, overrides = {}) => c.placeOrder({ customerId: 'alice', lines: [kb], shippingMethod: 'standard', paymentToken: 'tok_visa', ...overrides });

for (const storage of ['memory', 'sqlite']) {
  describe(`placeOrder with ${storage} storage`, () => {
    test('success: stock reserved, paid, charged once with the order id as idempotency key, customer emailed', async () => {
      const { c, mail, stock, settle } = await setup(storage);
      const order = await place(c);
      assert.equal(order.status, 'paid');
      assert.equal(order.totalCents, 2 * 8_999);
      assert.equal(order.createdAt, '2026-12-02T10:00:00.000Z');
      assert.equal(await stock('kb-1'), 8);
      assert.deepEqual([...c.payments.charges.keys()], ['o-1']);
      assert.equal(order.paymentId, 'ch_1');
      assert.deepEqual(await c.getOrder({ orderId: 'o-1', customerId: 'alice' }), order);
      await settle();
      assert.deepEqual(mail, [{ to: 'alice', text: 'Order o-1 confirmed, total 179.98 USD' }]);
    });

    test('declined payment: stock released, order marked failed, customer told', async () => {
      const { c, mail, stock, settle } = await setup(storage);
      await assert.rejects(place(c, { paymentToken: 'tok_declined' }), { code: 'payment_failed' });
      assert.equal(await stock('kb-1'), 10);
      assert.equal((await c.getOrder({ orderId: 'o-1', customerId: 'alice' })).status, 'payment_failed');
      await settle();
      assert.deepEqual(mail.map((m) => m.text), ['Payment for order o-1 failed']);
    });

    test('out of stock on a later line: earlier lines are rolled back, no order, no email', async () => {
      const { c, mail, stock, settle } = await setup(storage);
      await assert.rejects(place(c, { lines: [kb, { productId: 'dock-1', quantity: 6 }] }), { code: 'out_of_stock' });
      assert.equal(await stock('kb-1'), 10);
      await assert.rejects(c.getOrder({ orderId: 'o-1', customerId: 'alice' }), { code: 'order_not_found' });
      assert.equal(c.payments.charges.size, 0);
      await settle();
      assert.equal(mail.length, 0);
    });

    test('unknown product is reported by id', async () => {
      const { c } = await setup(storage);
      await assert.rejects(place(c, { lines: [{ productId: 'ghost', quantity: 1 }] }), { code: 'product_not_found', details: { missing: ['ghost'] } });
    });

    test("another customer's order looks like a missing one", async () => {
      const { c } = await setup(storage);
      await place(c);
      await assert.rejects(c.getOrder({ orderId: 'o-1', customerId: 'mallory' }), { code: 'order_not_found' });
    });

    test('12 concurrent buyers for 5 docks: exactly 5 orders, stock 0', async () => {
      const { c, stock } = await setup(storage, { delayMs: 5 });
      const results = await Promise.allSettled(Array.from({ length: 12 }, (_, i) =>
        place(c, { customerId: `c${i}`, lines: [{ productId: 'dock-1', quantity: 1 }] })));
      const ok = results.filter((r) => r.status === 'fulfilled');
      assert.equal(ok.length, 5);
      assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'out_of_stock'));
      assert.equal(await stock('dock-1'), 0);
      for (const r of ok) assert.equal((await c.getOrder({ orderId: r.value.id, customerId: r.value.customerId })).status, 'paid');
    });

    // Another request's slow transaction is open, and then rolls back, while these orders finish their payment.
    // Writes made outside db.transaction would join it (sqlite) or be overwritten by its rollback (memory).
    const slowFailingTransaction = (c) => c.db.transaction(async () => {
      await new Promise((r) => setTimeout(r, 30));
      throw new Error('other request failed');
    }).catch(() => {});

    test("another request's rollback does not undo a payment that finished meanwhile", async () => {
      const { c } = await setup(storage, { delayMs: 10 });
      const placing = place(c);
      await Promise.all([placing, slowFailingTransaction(c)]);
      assert.equal((await c.getOrder({ orderId: 'o-1', customerId: 'alice' })).status, 'paid');
    });

    test("another request's rollback does not undo a compensation that ran meanwhile", async () => {
      const { c, stock } = await setup(storage, { delayMs: 10 });
      const placing = assert.rejects(place(c, { paymentToken: 'tok_declined' }), { code: 'payment_failed' });
      await Promise.all([placing, slowFailingTransaction(c)]);
      assert.equal((await c.getOrder({ orderId: 'o-1', customerId: 'alice' })).status, 'payment_failed');
      assert.equal(await stock('kb-1'), 10);
    });

    test('a decline running alongside a success does not undo it', async () => {
      const { c, stock } = await setup(storage, { delayMs: 5 });
      const [good, bad] = await Promise.allSettled([place(c), place(c, { customerId: 'bob', paymentToken: 'tok_declined' })]);
      assert.equal(good.status, 'fulfilled');
      assert.equal(bad.status, 'rejected');
      assert.equal((await c.getOrder({ orderId: good.value.id, customerId: 'alice' })).status, 'paid');
      assert.equal(await stock('kb-1'), 8);
    });
  });
}

test('the pipeline validates, logs and times every placeOrder', async () => {
  const { c, logs } = await setup('memory');
  await assert.rejects(place(c, { lines: [{ productId: 'kb-1', quantity: '2' }] }), { name: 'ZodError' });
  await place(c, { extra: 'ignored' });
  assert.deepEqual(logs.filter((l) => l.startsWith('placeOrder')), [
    'placeOrder: start', 'placeOrder: failed (ZodError)', 'placeOrder: start', 'placeOrder: ok',
  ]);
  assert.equal(c.metrics.count('placeOrder'), 2);
});

test('a failing subscriber does not fail the order', async () => {
  const { c, logs, settle } = await setup('memory');
  c.events.subscribe('order.placed', () => { throw new Error('analytics is down'); });
  assert.equal((await place(c)).status, 'paid');
  await settle();
  assert.ok(logs.includes('subscriber of order.placed failed: analytics is down'));
});
