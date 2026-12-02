// file: test/products.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';

const server = createApp();
let base;
before(async () => {
  await new Promise((resolve) => server.listen(0, resolve));   // 0 = any free port
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const post = (body) => fetch(`${base}/products`, { method: 'POST', body });

test('lists products', async () => {
  const res = await fetch(`${base}/products?page=1`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).length, 2);
});

test('creates a product, then reads it back', async () => {
  const res = await post(JSON.stringify({ name: ' Monitor ', priceInCents: 19900 }));
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.deepEqual(created, { id: 3, name: 'Monitor', priceInCents: 19900 });
  assert.deepEqual(await (await fetch(`${base}/products/3`)).json(), created);
});

for (const [label, body] of [
  ['broken JSON', '{"name":'],
  ['null body', 'null'],
  ['missing name', '{"priceInCents":1}'],
  ['negative price', '{"name":"x","priceInCents":-1}'],
  ['fractional price', '{"name":"x","priceInCents":1.5}'],
]) {
  test(`rejects ${label} with 400`, async () => {
    assert.equal((await post(body)).status, 400);
  });
}

test('rejects an oversized body with 413', async () => {
  assert.equal((await post('x'.repeat(200 * 1024))).status, 413);
});

test('returns 404 for an unknown product and an unknown route', async () => {
  assert.equal((await fetch(`${base}/products/999`)).status, 404);
  assert.equal((await fetch(`${base}/nope`)).status, 404);
});

test('hides internal error details', async () => {
  const logged = [];
  const broken = createApp({
    repository: { findAll: async () => { throw new Error('password=hunter2'); } },
    log: (err) => logged.push(err),
  });
  await new Promise((resolve) => broken.listen(0, resolve));
  const res = await fetch(`http://localhost:${broken.address().port}/products`);
  assert.equal(res.status, 500);
  assert.doesNotMatch(await res.text(), /hunter2/);
  assert.equal(logged.length, 1);
  broken.close();
});
