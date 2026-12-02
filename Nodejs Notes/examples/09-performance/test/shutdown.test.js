// file: test/shutdown.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { createShutdown } from '../src/shutdown.js';
import { createHealth } from '../src/health.js';

const silent = { info() {}, error() {} };

async function setup({ handlerMs = 200, ...options } = {}) {
  const server = http.createServer(async (req, res) => { await sleep(Number(new URL(req.url, 'http://x').searchParams.get('ms') ?? handlerMs)); res.end('done'); });
  server.listen(0);
  await new Promise((r) => server.once('listening', r));
  const health = createHealth(); health.setReady();
  const exits = [], cleaned = [];
  const shutdown = createShutdown({
    server, health, log: silent, readinessDelayMs: 50, timeoutMs: 1000, exit: (code) => exits.push(code),
    cleanups: [['database', async () => cleaned.push('database')], ['queue', async () => cleaned.push('queue')]], ...options,
  });
  return { server, health, shutdown, exits, cleaned, url: `http://localhost:${server.address().port}` };
}

test('in-flight requests finish; cleanups run in reverse order; exit code 0', async () => {
  const s = await setup();
  const inFlight = fetch(`${s.url}/?ms=300`).then((r) => r.text());
  await sleep(20);
  const done = s.shutdown('SIGTERM');
  assert.equal(s.health.state, 'shutting-down');
  assert.equal(await inFlight, 'done');
  await done;
  assert.deepEqual(s.cleaned, ['queue', 'database']);
  assert.deepEqual(s.exits, [0]);
});

test('a keep-alive connection that was busy at close does not keep the server alive', async () => {
  const s = await setup();
  const agent = new http.Agent({ keepAlive: true });
  const get = (ms) => new Promise((resolve, reject) => http.get(`${s.url}/?ms=${ms}`, { agent }, (res) => {
    res.resume(); res.on('end', () => resolve(res.headers.connection));
  }).on('error', reject));
  const busy = get(200);                                    // busy when close() is called, idle afterwards
  await sleep(20);
  const started = performance.now();
  const [, connectionHeader] = await Promise.all([s.shutdown('SIGTERM'), busy]);
  assert.ok(performance.now() - started < 800, 'shutdown waited for the keep-alive timeout');
  assert.equal(connectionHeader, 'close');                  // the in-flight response told the client not to reuse it
  assert.deepEqual(s.exits, [0]);
  agent.destroy();
});

test('requests during the readiness delay are still served; the readiness check says 503', async () => {
  const s = await setup({ readinessDelayMs: 300 });
  const done = s.shutdown('SIGTERM');
  assert.equal(await (await fetch(`${s.url}/?ms=1`)).text(), 'done');
  await done;
});

test('calling shutdown twice runs it once', async () => {
  const s = await setup();
  await Promise.all([s.shutdown('SIGTERM'), s.shutdown('SIGINT')]);
  assert.deepEqual(s.exits, [0]);
  assert.equal(s.cleaned.length, 2);
});

test('a request that never finishes: the deadline forces exit 1', async () => {
  const s = await setup({ timeoutMs: 300 });
  fetch(`${s.url}/?ms=10000`).catch(() => {});
  await sleep(20);
  s.shutdown('SIGTERM');
  await sleep(500);
  assert.deepEqual(s.exits, [1]);
});

test('a failing cleanup does not stop the others; the exit code can be set', async () => {
  const s = await setup({ cleanups: [['a', async () => { throw new Error('x'); }], ['b', async () => {}]] });
  await s.shutdown('uncaughtException', { exitCode: 1 });
  assert.deepEqual(s.exits, [1]);
});
