// file: test/idempotency.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import express from 'express';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRedis } from '../src/redis.js';
import { idempotency } from '../src/idempotency/idempotency.js';

let redis, server, base, charges;
before(async () => {
  redis = createRedis();
  await redis.flushdb();
  charges = [];
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { req.user = { id: req.get('x-user') ?? 'u1' }; next(); });
  app.post('/payments', idempotency(redis), async (req, res) => {
    if (req.body.amount === 13) throw new Error('payment provider crashed');
    await sleep(100);                                           // a slow provider call
    charges.push(req.body.amount);
    res.status(201).json({ paymentId: `pay_${charges.length}`, amount: req.body.amount });
  });
  app.use((err, req, res, next) => res.status(500).json({ error: 'internal' }));
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(async () => { server.close(); await redis.quit(); });

const pay = (key, amount, user = 'u1') => fetch(`${base}/payments`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-user': user, ...(key && { 'idempotency-key': key }) },
  body: JSON.stringify({ amount }),
}).then(async (r) => ({ status: r.status, replayed: r.headers.get('idempotent-replayed'), body: await r.json() }));

test('a retried request with the same key is charged once and gets the same response', async () => {
  const first = await pay('key-aaaaaaaa', 500);
  const second = await pay('key-aaaaaaaa', 500);
  assert.equal(first.status, 201);
  assert.deepEqual(second.body, first.body);
  assert.equal(second.status, 201);
  assert.equal(second.replayed, 'true');
  assert.deepEqual(charges, [500]);
});

test('concurrent duplicates: one runs, the others get 409 while it is in progress', async () => {
  charges.length = 0;
  const results = await Promise.all(Array.from({ length: 5 }, () => pay('key-bbbbbbbb', 700)));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409, 409]);
  assert.deepEqual(charges, [700]);
});

test('the same key with a different body is rejected', async () => {
  await pay('key-cccccccc', 100);
  assert.equal((await pay('key-cccccccc', 999)).status, 422);
});

test('keys are scoped per user', async () => {
  charges.length = 0;
  await pay('key-dddddddd', 1, 'alice');
  await pay('key-dddddddd', 1, 'bob');
  assert.equal(charges.length, 2);
});

test('after a server error the key is released, so the client can retry', async () => {
  assert.equal((await pay('key-eeeeeeee', 13)).status, 500);
  assert.equal(await redis.exists('idem:u1:POST:/payments:key-eeeeeeee'), 0);
});

test('missing or malformed keys are rejected', async () => {
  assert.equal((await pay(undefined, 1)).status, 400);
  assert.equal((await pay('bad key!', 1)).status, 400);
});
