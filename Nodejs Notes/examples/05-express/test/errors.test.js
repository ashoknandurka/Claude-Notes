// file: test/errors.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startApp } from './helpers.js';
import { createProductsRepository } from '../src/modules/products/products.repository.js';

let app;
before(async () => {
  const repository = createProductsRepository();
  repository.findById = async () => { throw new Error('connection refused: password=hunter2'); };
  app = await startApp({ repository });
});
after(() => app.close());

test('unknown routes give a JSON 404', async () => {
  const res = await app.request('GET', '/api/v1/nothing');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'ROUTE_NOT_FOUND');
});

test('broken JSON is a 400, and the connection is not reused', async () => {
  const res = await app.request('POST', '/api/v1/products', { body: '{"name":', headers: { 'content-type': 'application/json' } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID_JSON');
  assert.equal(res.headers.get('connection'), 'close');
});

test('a body over the limit is a 413', async () => {
  const res = await app.request('POST', '/api/v1/products', { json: { name: 'x'.repeat(200_000) } });
  assert.equal(res.status, 413);
  assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('a body without the JSON content type is a 415, not silently ignored', async () => {
  const res = await app.request('POST', '/api/v1/products', { body: '{"name":"x"}', headers: { 'content-type': 'text/plain' } });
  assert.equal(res.status, 415);
});

test('JSON that is not an object is a 400 (strict mode)', async () => {
  const res = await app.request('POST', '/api/v1/products', { body: '"just a string"', headers: { 'content-type': 'application/json' } });
  assert.equal(res.status, 400);
});

test('an unexpected error is a generic 500, logged once with details', async () => {
  const res = await app.request('GET', '/api/v1/products/1');
  assert.equal(res.status, 500);
  assert.deepEqual(Object.keys(res.body.error).sort(), ['code', 'message', 'requestId']);
  assert.doesNotMatch(JSON.stringify(res.body), /hunter2/);
  assert.equal(app.logs.error.length, 1);
  assert.equal(app.logs.error[0].requestId, res.body.error.requestId);
});

test('request ids: a safe incoming id is kept, an unsafe one is replaced', async () => {
  const kept = await app.request('GET', '/health', { headers: { 'x-request-id': 'abc-123' } });
  assert.equal(kept.headers.get('x-request-id'), 'abc-123');
  const replaced = await app.request('GET', '/health', { headers: { 'x-request-id': 'bad id <script>' } });
  assert.match(replaced.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
});

test('the access log has one line per request, without the query string', async () => {
  const before = app.logs.access.length;
  await app.request('GET', '/health?token=secret');
  await new Promise((r) => setImmediate(r));
  const line = app.logs.access.at(-1);
  assert.equal(app.logs.access.length, before + 1);
  assert.equal(line.path, '/health');
  assert.equal(line.status, 200);
});

test('the framework is not advertised', async () => {
  assert.equal((await app.request('GET', '/health')).headers.get('x-powered-by'), null);
});
