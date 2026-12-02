// file: test/app.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { loadConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import { createApp } from '../src/app.js';

async function start(env) {
  const config = loadConfig({ APP_VERSION: '1.4.0', GIT_SHA: 'abc1234', ...env });
  const lines = [];
  const sink = new Writable({ write(chunk, enc, cb) { lines.push(JSON.parse(chunk)); cb(); } });
  const health = { ready: true };
  const server = createApp({ config, logger: createLogger(config, sink), health }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, health, lines, close: () => new Promise((r) => server.close(r)) };
}

const prodEnv = { NODE_ENV: 'production', DATABASE_URL: 'postgres://u:p@db/shop', JWT_SECRET: 'z'.repeat(40) };

test('readiness follows the health flag; liveness does not', async (t) => {
  const s = await start({});
  t.after(s.close);
  assert.equal((await fetch(`${s.base}/readyz`)).status, 200);
  s.health.ready = false;
  assert.equal((await fetch(`${s.base}/readyz`)).status, 503);
  assert.equal((await fetch(`${s.base}/healthz`)).status, 200);
});

test('/version reports the build', async (t) => {
  const s = await start({});
  t.after(s.close);
  assert.deepEqual(await (await fetch(`${s.base}/version`)).json(), { version: '1.4.0', gitSha: 'abc1234' });
});

test('production hides error details from clients but logs them', async (t) => {
  const s = await start(prodEnv);
  t.after(s.close);
  const res = await fetch(`${s.base}/boom`);
  const body = await res.json();
  assert.equal(res.status, 500);
  assert.equal(body.error, 'Internal Server Error');
  assert.ok(body.requestId);
  const logged = s.lines.find((l) => l.msg === 'unhandled error');
  assert.match(logged.err.message, /hunter2/);
  assert.equal(logged.version, '1.4.0');
});

test('development shows the error message', async (t) => {
  const s = await start({});
  t.after(s.close);
  const body = await (await fetch(`${s.base}/boom`)).json();
  assert.match(body.error, /hunter2/);
});

test('logs redact credentials', async (t) => {
  const s = await start(prodEnv);
  t.after(s.close);
  await fetch(`${s.base}/products`, { headers: { authorization: 'Bearer abc.def.ghi' } });
  const line = s.lines.find((l) => l.msg === 'request completed');
  assert.equal(line.req.headers.authorization, '[redacted]');
});
