// Integration tests: real HTTP requests against the real database (api_dev, freshly loaded).
// Run with: npm test   (node --import tsx --test test/*.test.ts)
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
  await pool.end();
});

const post = (path: string, body: unknown) =>
  fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('health check reports pool status', async () => {
  const res = await fetch(base + '/health');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('creates a product and rejects a duplicate SKU with 409', async () => {
  const sku = 'T-' + Date.now();
  const created = await post('/products', { sku, name: 'Test Lamp', price: '19.90', stock: 3, tags: ['test'] });
  assert.equal(created.status, 201);
  const body = await created.json();
  assert.equal(body.price, '19.90');                          // exact string, not 19.9
  assert.equal(typeof body.id, 'number');                     // int8 parser
  assert.deepEqual(body.tags, ['test']);

  const dup = await post('/products', { sku, name: 'Again', price: 5 });
  assert.equal(dup.status, 409);
  assert.deepEqual(await dup.json(), {
    error: 'A product with this SKU already exists.', details: { field: 'sku' },
  });
});

test('validation errors return 400 before touching the database', async () => {
  const res = await post('/products', { sku: '', name: 'X', price: '-1' });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(body.details.some((d: { path: string }) => d.path === 'price'));
});

test('malformed or oversized JSON bodies are client errors, not 500', async () => {
  const bad = await fetch(base + '/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sku":' });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'Malformed JSON body.');
  const huge = await post('/products', { sku: 'X', name: 'x'.repeat(200_000), price: 1 });
  assert.equal(huge.status, 413);
});

test('PATCH changes only the fields that were sent', async () => {
  const created = await (await post('/products', { sku: 'P-' + Date.now(), name: 'Patch Me', price: '10.00', stock: 7, tags: ['a'] })).json();
  const res = await fetch(`${base}/products/${created.id}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ price: '12.00' }),
  });
  const updated = await res.json();
  assert.equal(updated.price, '12.00');
  assert.equal(updated.stock, 7);                    // unchanged
  assert.deepEqual(updated.tags, ['a']);             // unchanged
  const empty = await fetch(`${base}/products/${created.id}`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(empty.status, 400);
});

test('keyset pagination returns every product exactly once', async () => {
  const seen: number[] = [];
  let cursor: string | null = null;
  do {
    const url: string = `${base}/products?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
    const page: { items: { id: number }[]; nextCursor: string | null } = await (await fetch(url)).json();
    seen.push(...page.items.map((p) => p.id));
    cursor = page.nextCursor;
  } while (cursor);
  const { rows } = await pool.query('SELECT count(*) AS n FROM products');
  assert.equal(seen.length, rows[0].n);
  assert.equal(new Set(seen).size, seen.length);
});

test('search input is a value, never SQL', async () => {
  const attack = encodeURIComponent("x' OR '1'='1");
  const res = await (await fetch(`${base}/products?q=${attack}`)).json();
  assert.equal(res.items.length, 0);
  const wildcard = await (await fetch(`${base}/products?q=%25`)).json();     // a literal %
  assert.equal(wildcard.items.length, 0);
});

test('placing an order is atomic', async () => {
  const before = (await pool.query("SELECT stock FROM products WHERE sku = 'KB-001'")).rows[0].stock;

  const ok = await post('/orders', { customerId: 1, items: [{ productId: 1, quantity: 2 }, { productId: 2, quantity: 1 }] });
  assert.equal(ok.status, 201);
  const order = await ok.json();
  assert.equal(order.total, '204.48');                       // 2 x 89.99 + 24.50
  assert.equal(order.items.length, 2);

  // Second line cannot be fulfilled: nothing from this order may be kept
  const fail = await post('/orders', { customerId: 1, items: [{ productId: 1, quantity: 1 }, { productId: 4, quantity: 99 }] });
  assert.equal(fail.status, 409);
  const after = (await pool.query("SELECT stock FROM products WHERE sku = 'KB-001'")).rows[0].stock;
  assert.equal(after, before - 2);                            // only the successful order changed stock

  const noCustomer = await post('/orders', { customerId: 999, items: [{ productId: 2, quantity: 1 }] });
  assert.equal(noCustomer.status, 422);
  assert.equal((await noCustomer.json()).error, 'Customer does not exist.');
});

test('concurrent orders never oversell', async () => {
  // MN-003 (id 3) has stock 2. Fire 6 orders for 1 unit each at the same time.
  const results = await Promise.all(
    Array.from({ length: 6 }, () => post('/orders', { customerId: 2, items: [{ productId: 3, quantity: 1 }] })),
  );
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 201, 409, 409, 409, 409]);
  const { rows } = await pool.query('SELECT stock FROM products WHERE id = 3');
  assert.equal(rows[0].stock, 0);
});
