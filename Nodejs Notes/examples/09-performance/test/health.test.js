// file: test/health.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHealth } from '../src/health.js';
import { startApp } from './helpers.js';

test('liveness is always 200; readiness reflects state and dependencies', async () => {
  let dbUp = true;
  const health = createHealth({ checks: { database: async () => { if (!dbUp) throw new Error('connection refused'); } }, timeoutMs: 100 });
  const app = await startApp({ health });
  try {
    const get = async (p) => { const r = await fetch(app.url + p); return [r.status, await r.json()]; };
    assert.deepEqual(await get('/health/ready'), [200, { status: 'ready', checks: { database: 'ok' } }]);
    dbUp = false;
    assert.deepEqual(await get('/health/ready'), [503, { status: 'degraded', checks: { database: 'failed: connection refused' } }]);
    assert.equal((await get('/health/live'))[0], 200);                 // a database outage must not restart every instance
    health.setShuttingDown();
    assert.deepEqual(await get('/health/ready'), [503, { status: 'shutting-down' }]);
  } finally { app.close(); }
});

test('a hanging dependency check times out instead of hanging the probe', async () => {
  const health = createHealth({ checks: { cache: () => new Promise(() => {}) }, timeoutMs: 100 });
  const app = await startApp({ health });
  try {
    const t = performance.now();
    const res = await fetch(`${app.url}/health/ready`);
    assert.equal(res.status, 503);
    assert.ok(performance.now() - t < 500);
    assert.deepEqual((await res.json()).checks, { cache: 'failed: timeout' });
  } finally { app.close(); }
});

test('not ready while starting', async () => {
  const health = createHealth();
  const app = await startApp({ health: { ...health, setReady() {}, live: health.live, ready: health.ready } });
  try { assert.equal((await fetch(`${app.url}/health/ready`)).status, 503); } finally { app.close(); }
});
