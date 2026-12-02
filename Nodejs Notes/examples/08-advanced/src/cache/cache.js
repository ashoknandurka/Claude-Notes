// file: src/cache/cache.js
import { randomUUID } from 'node:crypto';

// Cache-aside on Redis:
//   - each key expires (TTL with random jitter, so keys created together do not expire together)
//   - concurrent misses in one process share one load (single flight)
//   - concurrent misses across processes: one loads, the others wait briefly for its result (a short Redis lock)
//   - if Redis fails, the loader is called directly: the cache must never be required for correctness
export function createCache(redis, { prefix = 'cache:', defaultTtlSec = 60, jitter = 0.1, lockMs = 5_000, log = () => {} } = {}) {
  const inflight = new Map();
  const stats = { hits: 0, misses: 0, loads: 0, errors: 0 };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function safe(op, fallback) {
    try { return await op(); } catch (err) { stats.errors++; log({ msg: 'cache unavailable', err: err.message }); return fallback; }
  }
  const ttlFor = (ttl) => Math.max(1, Math.round(ttl * (1 + (Math.random() * 2 - 1) * jitter)));

  async function loadAndStore(key, ttl, loader) {
    const lockKey = `${prefix}lock:${key}`, token = randomUUID();
    const gotLock = await safe(() => redis.set(lockKey, token, 'PX', lockMs, 'NX'), 'OK');
    if (gotLock !== 'OK') {
      // Someone else is loading: wait for their value, but not forever.
      for (let i = 0; i < 20; i++) {
        await sleep(25);
        const cached = await safe(() => redis.get(prefix + key), null);
        if (cached !== null) { stats.hits++; return JSON.parse(cached); }
      }
    }
    try {
      stats.loads++;
      const value = await loader();
      if (value !== undefined) await safe(() => redis.set(prefix + key, JSON.stringify(value), 'EX', ttlFor(ttl)), null);
      return value;
    } finally {
      // Delete the lock only if it is still ours (it may have expired and been taken by someone else).
      await safe(() => redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0", 1, lockKey, token), 0);
    }
  }

  return {
    stats,
    async getOrLoad(key, loader, { ttlSec = defaultTtlSec } = {}) {
      const cached = await safe(() => redis.get(prefix + key), null);
      if (cached !== null) { stats.hits++; return JSON.parse(cached); }
      stats.misses++;
      if (inflight.has(key)) return inflight.get(key);
      const promise = loadAndStore(key, ttlSec, loader).finally(() => inflight.delete(key));
      inflight.set(key, promise);
      return promise;
    },
    async invalidate(...keys) {
      if (keys.length) await safe(() => redis.del(...keys.map((k) => prefix + k)), 0);
    },
  };
}
