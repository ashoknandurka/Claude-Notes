// file: test/security.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startApp, WEB } from './helpers.js';
import { createLoginThrottle } from '../src/middleware/login-throttle.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.close());

test('security headers are set', async () => {
  const h = (await app.request('GET', '/nothing')).headers;
  assert.equal(h.get('content-security-policy'), "default-src 'none';frame-ancestors 'none'");
  assert.equal(h.get('x-content-type-options'), 'nosniff');
  assert.match(h.get('strict-transport-security'), /max-age=\d+/);
  assert.equal(h.get('x-powered-by'), null);
});

test('CORS: the allowed origin gets headers; others do not', async () => {
  const ok = await app.request('OPTIONS', '/auth/me', { headers: { origin: WEB, 'access-control-request-method': 'GET',
    'access-control-request-headers': 'authorization' } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), WEB);
  assert.equal(ok.headers.get('access-control-allow-credentials'), 'true');
  const evil = await app.request('OPTIONS', '/auth/me', { headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' } });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);      // the browser will block the real request
  assert.equal((await app.request('GET', '/auth/me', { headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin'), null);
});

test('CSRF: cookie routes reject other origins and cross-site requests', async () => {
  const { cookie } = await app.registerAndLogin('csrf@example.com');
  const evil = await app.request('POST', '/auth/refresh', { cookie, headers: { origin: 'https://evil.example' } });
  assert.equal(evil.status, 403);
  const noOrigin = await app.request('POST', '/auth/refresh', { cookie, headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(noOrigin.status, 403);
  const fromWeb = await app.request('POST', '/auth/refresh', { cookie, headers: { origin: WEB } });
  assert.equal(fromWeb.status, 200);
});

test('brute force: the account locks after 5 failures, even with the right password', async () => {
  await app.registerAndLogin('target@example.com');
  const attempt = (password) => app.request('POST', '/auth/login', { json: { email: 'target@example.com', password } });
  for (let i = 0; i < 5; i++) assert.equal((await attempt('guess number ' + i)).status, 401);
  const locked = await attempt('correct horse battery');
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers.get('retry-after')) > 0);
});

test('the throttle doubles the lock and resets after success', () => {
  let t = 0;
  const throttle = createLoginThrottle({ maxFailures: 2, baseLockMs: 1000, now: () => t });
  throttle.fail('a'); throttle.check('a');
  throttle.fail('a'); assert.throws(() => throttle.check('a'), { status: 429 });
  t = 1000; throttle.check('a');
  throttle.fail('a');                                        // third failure: 2 s lock
  t = 2999; assert.throws(() => throttle.check('a'));
  t = 3000; throttle.check('a');
  throttle.succeed('a'); throttle.fail('a'); throttle.check('a');
});

test('per-IP limit on auth routes', async () => {
  const limited = await startApp({ authRequestsPerMinute: 20 });
  try {
    const statuses = [];
    for (let i = 0; i < 21; i++) statuses.push((await limited.request('POST', '/auth/refresh')).status);
    assert.equal(statuses.at(-1), 429);
    assert.equal(statuses.filter((s) => s === 429).length, 1);
  } finally { await limited.close(); }
});

test('unexpected errors are hidden from the client and logged', async () => {
  const broken = await startApp({ users: { findByEmail: async () => { throw new Error('db password=hunter2'); } } });
  try {
    const res = await broken.request('POST', '/auth/login', { json: { email: 'x@example.com', password: 'whatever' } });
    assert.equal(res.status, 500);
    assert.doesNotMatch(JSON.stringify(res.body), /hunter2/);
    assert.equal(broken.logs.length, 1);
  } finally { await broken.close(); }
});
