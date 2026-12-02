// file: test/resilience.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { retry, isRetryableHttpError } from '../src/resilience/retry.js';
import { createCircuitBreaker, CircuitOpenError } from '../src/resilience/circuit-breaker.js';
import { createServiceClient } from '../src/resilience/service-client.js';

const noSleep = async () => {};

test('retry: succeeds after transient failures, with growing, jittered delays', async () => {
  const delays = [];
  let n = 0;
  const result = await retry(async () => { if (++n < 4) throw new Error('flaky'); return 'ok'; },
    { attempts: 5, baseMs: 100, sleep: async (ms) => { delays.push(ms); } });
  assert.equal(result, 'ok');
  assert.equal(n, 4);
  delays.forEach((d, i) => assert.ok(d >= 0 && d <= 100 * 2 ** i, `delay ${i}: ${d}`));
});

test('retry: the delay is random (jitter), not the same for every client', async () => {
  const delays = [];
  for (let i = 0; i < 20; i++) {
    let n = 0;
    await retry(async () => { if (n++ === 0) throw new Error('x'); }, { baseMs: 1000, sleep: async (ms) => { delays.push(ms); } });
  }
  assert.ok(new Set(delays).size > 10, `delays: ${delays.join()}`);
});

test('retry: stops at the attempt limit, and never retries non-retryable errors', async () => {
  let n = 0;
  await assert.rejects(retry(async () => { n++; throw new Error('x'); }, { attempts: 3, sleep: noSleep }), /x/);
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(retry(async () => { n++; throw Object.assign(new Error('bad'), { status: 400 }); },
    { attempts: 3, isRetryable: isRetryableHttpError, sleep: noSleep }));
  assert.equal(n, 1);
});

test('retry: an abort signal stops waiting', async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(new Error('client left')), 20);
  await assert.rejects(retry(async () => { throw new Error('x'); }, { attempts: 10, baseMs: 10_000, signal: ac.signal }), /client left/);
});

test('retry: Retry-After from the server is respected', async () => {
  const delays = [];
  let n = 0;
  await retry(async () => { if (++n === 1) throw Object.assign(new Error('busy'), { retryAfterMs: 2000 }); return 1; },
    { sleep: async (ms) => { delays.push(ms); } });
  assert.deepEqual(delays, [2000]);
});

test('isRetryableHttpError', () => {
  for (const s of [429, 502, 503, 504]) assert.equal(isRetryableHttpError({ status: s }), true, s);
  for (const s of [400, 401, 404, 409, 422, 500]) assert.equal(isRetryableHttpError({ status: s }), false, s);
  assert.equal(isRetryableHttpError({ name: 'TimeoutError' }), true);
  assert.equal(isRetryableHttpError(new CircuitOpenError('x')), false);
});

test('circuit breaker: opens on a high failure rate, fails fast, then recovers through half-open', async () => {
  let t = 0;
  const changes = [];
  const cb = createCircuitBreaker({ minimumCalls: 4, failureThreshold: 0.5, openMs: 1000, now: () => t, onStateChange: (c) => changes.push(c.to) });
  const ok = () => cb.call(async () => 'ok'), fail = () => cb.call(async () => { throw new Error('down'); });
  await ok(); await fail().catch(() => {}); await ok();
  assert.equal(cb.state, 'CLOSED');                         // 3 calls: below minimumCalls
  await fail().catch(() => {});                              // 2 of 4 failed: 50%
  assert.equal(cb.state, 'OPEN');
  let touched = false;
  await assert.rejects(cb.call(async () => { touched = true; }), CircuitOpenError);
  assert.equal(touched, false);                              // the dependency was not called
  t = 1000;
  assert.equal(cb.state, 'HALF_OPEN');
  await assert.rejects(fail());                              // trial fails: open again
  assert.equal(cb.state, 'OPEN');
  t = 2000;
  assert.equal(await ok(), 'ok');                            // trial succeeds: closed
  assert.equal(cb.state, 'CLOSED');
  assert.deepEqual(changes, ['OPEN', 'HALF_OPEN', 'OPEN', 'HALF_OPEN', 'CLOSED']);
});

test('circuit breaker: only one trial call in half-open; old failures leave the window', async () => {
  let t = 0;
  const cb = createCircuitBreaker({ minimumCalls: 2, openMs: 100, windowMs: 1000, now: () => t });
  await cb.call(async () => { throw new Error(); }).catch(() => {});
  t = 2000;                                                   // the failure is now outside the window
  await cb.call(async () => { throw new Error(); }).catch(() => {});
  assert.equal(cb.state, 'CLOSED');
  await cb.call(async () => { throw new Error(); }).catch(() => {});
  assert.equal(cb.state, 'OPEN');
  t = 2100;
  let release;
  const trial = cb.call(() => new Promise((r) => { release = r; }));
  await assert.rejects(cb.call(async () => 'second'), CircuitOpenError);
  release('done');
  assert.equal(await trial, 'done');
});

test('circuit breaker: errors that are not failures (like 404) do not open it', async () => {
  const cb = createCircuitBreaker({ minimumCalls: 2, isFailure: (e) => e.status >= 500 });
  for (let i = 0; i < 5; i++) await cb.call(async () => { throw Object.assign(new Error(), { status: 404 }); }).catch(() => {});
  assert.equal(cb.state, 'CLOSED');
});

test('service client: retries 503 for GET, not for a POST without an idempotency key', async () => {
  const hits = { get: 0, post: 0 };
  const server = http.createServer((req, res) => {
    const kind = req.method.toLowerCase();
    if (++hits[kind] < 3) return res.writeHead(503).end();
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, key: req.headers['idempotency-key'] ?? null }));
  });
  await new Promise((r) => server.listen(0, r));
  try {
    const client = createServiceClient(`http://localhost:${server.address().port}`, { sleep: noSleep });
    assert.deepEqual(await client.get('/stock'), { ok: true, key: null });
    assert.equal(hits.get, 3);
    await assert.rejects(client.post('/charge', { amount: 5 }), { status: 503 });
    assert.equal(hits.post, 1);
    assert.deepEqual(await client.post('/charge', { amount: 5 }, { idempotencyKey: 'order-42-charge' }), { ok: true, key: 'order-42-charge' });
  } finally { server.close(); }
});
