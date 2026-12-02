// file: test/express-app.test.js   node:test + fetch against a real server on a random port.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../snippets/express-app.mjs';

let server, base;
before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });

test('creates and reads a product', async () => {
  const res = await post('/products', JSON.stringify({ name: 'Keyboard', priceCents: 8999 }));
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('location'), '/products/1');
  assert.deepEqual(await (await fetch(`${base}/products/1`)).json(), { id: '1', name: 'Keyboard', priceCents: 8999 });
});

test('errors become status codes', async () => {
  assert.equal((await post('/products', JSON.stringify({ name: '' }))).status, 400);
  assert.equal((await post('/products', '{not json')).status, 400);
  assert.equal((await fetch(`${base}/products/99`)).status, 404);
  assert.equal((await fetch(`${base}/nope`)).status, 404);
});

test('mock a function and fake timers', (t) => {
  const send = t.mock.fn(() => 'sent');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  setTimeout(() => send('alice'), 1_000);
  t.mock.timers.tick(999);
  assert.equal(send.mock.callCount(), 0);
  t.mock.timers.tick(1);
  assert.deepEqual(send.mock.calls[0].arguments, ['alice']);
});
