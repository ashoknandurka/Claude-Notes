// file: test/api.test.js
// The HTTP layer only: status codes, headers, the presented shape. Business rules are tested in the service tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContainer } from '../src/composition-root.js';
import { createApp } from '../src/app.js';
import { seed } from '../src/seed.js';

async function start(t) {
  const c = createContainer({ storage: 'sqlite', payments: { provider: 'fake' } }, { log: () => {}, ids: () => 'o-1' });
  await seed(c.catalog);
  const server = createApp(c).listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, { customer = 'alice', body, method = body ? 'POST' : 'GET' } = {}) => fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(customer && { 'x-customer-id': customer }) },
    body: body && JSON.stringify(body),
  });
}

const order = { lines: [{ productId: 'cable-1', quantity: 2 }], shippingMethod: 'express', paymentToken: 'tok_visa' };

test('POST /orders creates an order and presents it', async (t) => {
  const http = await start(t);
  const res = await http('/orders', { body: order });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('location'), '/orders/o-1');
  const body = await res.json();
  assert.deepEqual(body.lines, [{ productId: 'cable-1', name: 'USB-C cable', quantity: 2, unitPrice: 12.99 }]);
  assert.deepEqual(body.shipping, { method: 'express', price: 11.99 });
  assert.equal(body.total, 37.97);
  assert.equal(body.customerId, undefined);                     // internal fields are not part of the view
  assert.equal((await http('/orders/o-1')).status, 200);
});

test('maps errors to status codes', async (t) => {
  const http = await start(t);
  const status = async (path, opts) => (await http(path, opts)).status;
  assert.equal(await status('/orders', { body: order, customer: null }), 401);
  assert.equal(await status('/orders', { body: { ...order, shippingMethod: 'teleport' } }), 400);
  assert.equal(await status('/orders', { body: { ...order, lines: [{ productId: 'ghost', quantity: 1 }] } }), 422);
  assert.equal(await status('/orders', { body: { ...order, lines: [{ productId: 'dock-1', quantity: 6 }] } }), 409);
  assert.equal(await status('/orders', { body: { ...order, paymentToken: 'tok_declined' } }), 402);
  assert.equal(await status('/orders/o-1', { customer: 'mallory' }), 404);
});
