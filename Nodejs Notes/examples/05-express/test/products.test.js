// file: test/products.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { product, startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.close());

test('create returns 201, Location and the stored product with defaults', async () => {
  const res = await app.request('POST', '/api/v1/products', { json: product({ name: '  Mouse ' }) });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('location'), `/api/v1/products/${res.body.data.id}`);
  assert.equal(res.body.data.name, 'Mouse');
  assert.equal(res.body.data.stock, 0);
  const again = await app.request('GET', res.headers.get('location'));
  assert.deepEqual(again.body.data, res.body.data);
});

test('validation errors list every problem with its location', async () => {
  const res = await app.request('POST', '/api/v1/products', { json: { name: '', priceInCents: -1, category: 'toys', admin: true } });
  assert.equal(res.status, 422);
  assert.equal(res.body.error.code, 'VALIDATION_FAILED');
  const paths = res.body.error.details.map((d) => `${d.in}:${d.path}`).sort();
  assert.deepEqual(paths, ['body:', 'body:category', 'body:name', 'body:priceInCents']);   // '' = unknown key "admin"
  assert.match(res.body.error.requestId, /^[\w-]+$/);
});

test('duplicate names are a 409 conflict, case-insensitive', async () => {
  await app.request('POST', '/api/v1/products', { json: product({ name: 'Webcam' }) });
  const res = await app.request('POST', '/api/v1/products', { json: product({ name: 'WEBCAM' }) });
  assert.equal(res.status, 409);
});

test('PATCH changes only the fields sent: no defaults sneak in', async () => {
  const created = (await app.request('POST', '/api/v1/products', { json: product({ name: 'Desk', stock: 7 }) })).body.data;
  const res = await app.request('PATCH', `/api/v1/products/${created.id}`, { json: { priceInCents: 15000 } });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.stock, 7);
  assert.equal(res.body.data.priceInCents, 15000);
  assert.equal((await app.request('PATCH', `/api/v1/products/${created.id}`, { json: {} })).status, 422);
  assert.equal((await app.request('PATCH', `/api/v1/products/${created.id}`, { json: { id: 1 } })).status, 422);
});

test('PATCH to a name used by another product is a conflict, to its own name is fine', async () => {
  const a = (await app.request('POST', '/api/v1/products', { json: product({ name: 'Lamp' }) })).body.data;
  await app.request('POST', '/api/v1/products', { json: product({ name: 'Chair' }) });
  assert.equal((await app.request('PATCH', `/api/v1/products/${a.id}`, { json: { name: 'chair' } })).status, 409);
  assert.equal((await app.request('PATCH', `/api/v1/products/${a.id}`, { json: { name: 'Lamp' } })).status, 200);
});

test('DELETE returns 204, then 404', async () => {
  const { id } = (await app.request('POST', '/api/v1/products', { json: product({ name: 'Temp' }) })).body.data;
  assert.equal((await app.request('DELETE', `/api/v1/products/${id}`)).status, 204);
  assert.equal((await app.request('DELETE', `/api/v1/products/${id}`)).status, 404);
  assert.equal((await app.request('GET', `/api/v1/products/${id}`)).status, 404);
});

test('ids must be positive integers', async () => {
  for (const id of ['abc', '0', '-1', '1.5']) {
    assert.equal((await app.request('GET', `/api/v1/products/${id}`)).status, 422, id);
  }
});

test('v2 returns the new price shape; v1 is unchanged', async () => {
  const { id } = (await app.request('POST', '/api/v1/products', { json: product({ name: 'Speaker', priceInCents: 2500 }) })).body.data;
  const v2 = await app.request('GET', `/api/v2/products/${id}`);
  assert.deepEqual(v2.body.data.price, { amount: 2500, currency: 'INR', scale: 2 });
  assert.equal(v2.body.data.priceInCents, undefined);
  assert.equal((await app.request('GET', `/api/v1/products/${id}`)).body.data.priceInCents, 2500);
});

test('the repository returns copies: changing a result does not change stored data', async () => {
  const { createProductsRepository } = await import('../src/modules/products/products.repository.js');
  const repo = createProductsRepository();
  const { id } = await repo.insert({ name: 'A', priceInCents: 1 });
  (await repo.findById(id)).priceInCents = 999;
  (await repo.list({ filters: {}, sortField: 'id', direction: 1, limit: 10 }))[0].priceInCents = 999;
  assert.equal((await repo.findById(id)).priceInCents, 1);
});
