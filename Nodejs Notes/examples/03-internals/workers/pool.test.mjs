// file: workers/pool.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WorkerPool } from './pool.mjs';
const make = (o) => new WorkerPool(new URL('./task-worker.mjs', import.meta.url), { size: 2, ...o });
const withPool = (o, fn) => async () => { const p = make(o); try { await fn(p); } finally { await p.close(); } };
const opts = { timeout: 10_000 };

test('runs tasks and matches results to callers', opts, withPool({}, async (p) => {
  const r = await Promise.all([10, 100, 1000, 20].map((arg) => p.run({ name: 'primes', arg })));
  assert.deepEqual(r, [4, 25, 168, 8]);
}));
test('a failing task rejects and the worker is reused', opts, withPool({ size: 1 }, async (p) => {
  await assert.rejects(p.run({ name: 'fail' }), /task failed/);
  assert.equal(await p.run({ name: 'primes', arg: 10 }), 4);
}));
test('an error with an empty message is still a failure', opts, withPool({ size: 1 }, async (p) => {
  await assert.rejects(p.run({ name: 'failSilently' }));
}));
test('a worker file that cannot load fails the pool instead of looping', opts, async () => {
  const p = new WorkerPool(new URL('./missing.mjs', import.meta.url), { size: 2 });
  await assert.rejects(p.run({ name: 'primes', arg: 10 }), /missing\.mjs/);
  await assert.rejects(p.run({ name: 'primes', arg: 10 }), /missing\.mjs/);
  await p.close();
});
for (const [name, pattern] of [['crash', /exited with code 7/], ['uncaught', /escaped/]]) {
  test(`a worker lost to "${name}" rejects its task and is replaced`, opts, withPool({ size: 1 }, async (p) => {
    const doomed = assert.rejects(p.run({ name }), pattern);
    const queued = p.run({ name: 'primes', arg: 10 });
    await doomed;
    assert.equal(await queued, 4);
  }));
}
test('data that cannot be cloned rejects and keeps the worker', opts, withPool({ size: 1 }, async (p) => {
  await assert.rejects(p.run({ name: () => {} }), /could not be cloned/);
  assert.equal(await p.run({ name: 'primes', arg: 10 }), 4);
}));
test('a full queue rejects immediately', opts, withPool({ size: 1, maxQueue: 1 }, async (p) => {
  await p.run({ name: 'primes', arg: 10 });               // the worker is ready and idle
  const a = p.run({ name: 'primes', arg: 10 }), b = p.run({ name: 'primes', arg: 10 });
  await assert.rejects(p.run({ name: 'primes', arg: 10 }), { code: 'POOL_BUSY' });
  assert.deepEqual(await Promise.all([a, b]), [4, 4]);
}));
test('close rejects running and queued tasks, and later calls', opts, async () => {
  const p = make({ size: 1 });
  await p.run({ name: 'primes', arg: 10 });
  const all = [p.run({ name: 'primes', arg: 1e8 }), p.run({ name: 'primes', arg: 10 })].map((x) => assert.rejects(x));
  await p.close();
  await Promise.all(all);
  await assert.rejects(p.run({ name: 'primes', arg: 10 }), /closed/);
});
