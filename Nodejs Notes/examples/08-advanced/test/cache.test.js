// file: test/cache.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRedis } from '../src/redis.js';
import { createCache } from '../src/cache/cache.js';

let redis;
before(async () => { redis = createRedis(); await redis.flushdb(); });
after(() => redis.quit());

test('miss, then hit; the value survives JSON', async () => {
  const cache = createCache(redis, { prefix: 't1:' });
  let loads = 0;
  const load = async () => { loads++; return { id: 7, tags: ['a'] }; };
  assert.deepEqual(await cache.getOrLoad('p7', load), { id: 7, tags: ['a'] });
  assert.deepEqual(await cache.getOrLoad('p7', load), { id: 7, tags: ['a'] });
  assert.equal(loads, 1);
  assert.deepEqual(cache.stats, { hits: 1, misses: 1, loads: 1, errors: 0 });
});

test('100 concurrent misses in one process load once', async () => {
  const cache = createCache(redis, { prefix: 't2:' });
  let loads = 0;
  const load = async () => { loads++; await sleep(50); return 'v'; };
  await Promise.all(Array.from({ length: 100 }, () => cache.getOrLoad('hot', load)));
  assert.equal(loads, 1);
});

test('concurrent misses in three "instances" load once (stampede protection)', async () => {
  const instances = [createCache(redis, { prefix: 't3:' }), createCache(redis, { prefix: 't3:' }), createCache(redis, { prefix: 't3:' })];
  let loads = 0;
  const load = async () => { loads++; await sleep(100); return 'v'; };
  const results = await Promise.all(instances.flatMap((c) => Array.from({ length: 10 }, () => c.getOrLoad('hot', load))));
  assert.ok(results.every((r) => r === 'v'));
  assert.equal(loads, 1);
});

test('TTL is applied with jitter', async () => {
  const cache = createCache(redis, { prefix: 't4:', jitter: 0.2 });
  const ttls = [];
  for (let i = 0; i < 20; i++) { await cache.getOrLoad(`k${i}`, async () => i, { ttlSec: 100 }); ttls.push(await redis.ttl(`t4:k${i}`)); }
  assert.ok(ttls.every((t) => t >= 79 && t <= 120), ttls.join());
  assert.ok(new Set(ttls).size > 1, 'expected different TTLs');
});

test('invalidate removes the key, so the next read loads fresh data', async () => {
  const cache = createCache(redis, { prefix: 't5:' });
  let price = 100;
  await cache.getOrLoad('price', async () => price);
  price = 90;
  assert.equal(await cache.getOrLoad('price', async () => price), 100);     // stale until invalidated
  await cache.invalidate('price');
  assert.equal(await cache.getOrLoad('price', async () => price), 90);
});

test('undefined is not cached; errors from the loader are not cached', async () => {
  const cache = createCache(redis, { prefix: 't6:' });
  let loads = 0;
  await cache.getOrLoad('missing', async () => { loads++; return undefined; });
  await cache.getOrLoad('missing', async () => { loads++; return undefined; });
  assert.equal(loads, 2);
  await assert.rejects(cache.getOrLoad('boom', async () => { throw new Error('db down'); }), /db down/);
  assert.equal(await cache.getOrLoad('boom', async () => 'ok'), 'ok');
});

test('when Redis is down, values come from the loader and nothing crashes', async () => {
  const dead = createRedis('redis://127.0.0.1:1', { maxRetriesPerRequest: 0, retryStrategy: () => null, lazyConnect: true });
  const cache = createCache(dead, { log: () => {} });
  assert.equal(await cache.getOrLoad('x', async () => 'from database'), 'from database');
  assert.ok(cache.stats.errors > 0);
  let loads = 0;                                             // without Redis, single flight still protects the database
  await Promise.all(Array.from({ length: 50 }, () => cache.getOrLoad('y', async () => { loads++; await sleep(20); return 1; })));
  assert.equal(loads, 1);
  dead.disconnect();
});
