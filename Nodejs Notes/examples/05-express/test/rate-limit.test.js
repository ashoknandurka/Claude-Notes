// file: test/rate-limit.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startApp } from './helpers.js';

test('the 4th request in a window is rejected with 429 and standard headers', async () => {
  const app = await startApp({ env: { RATE_LIMIT_PER_MINUTE: '3' } });
  try {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await app.request('GET', '/api/v1/products')).status);
    assert.deepEqual(statuses, [200, 200, 200, 429]);
    const res = await app.request('GET', '/api/v1/products');
    assert.equal(res.body.error.code, 'RATE_LIMITED');
    assert.match(res.headers.get('ratelimit-policy'), /q=3; w=60/);
    assert.equal((await app.request('GET', '/health')).status, 200);   // health checks are not limited
  } finally { await app.close(); }
});

test('behind a proxy, clients are told apart by X-Forwarded-For only when trust proxy is set', async () => {
  for (const [trust, expected] of [['0', [200, 429]], ['1', [200, 200]]]) {
    const app = await startApp({ env: { RATE_LIMIT_PER_MINUTE: '1', TRUST_PROXY: trust } });
    try {
      const a = await app.request('GET', '/api/v1/products', { headers: { 'x-forwarded-for': '203.0.113.1' } });
      const b = await app.request('GET', '/api/v1/products', { headers: { 'x-forwarded-for': '203.0.113.2' } });
      assert.deepEqual([a.status, b.status], expected, `trust proxy ${trust}`);
    } finally { await app.close(); }
  }
});
