// file: demos/cache-latency.mjs
import { createRedis } from '../src/redis.js';
import { createCache } from '../src/cache/cache.js';
import { setTimeout as sleep } from 'node:timers/promises';

const redis = createRedis();
await redis.del('cache:product:7');
const cache = createCache(redis);
const loadFromDatabase = async () => { await sleep(40); return { id: 7, name: 'Keyboard', priceInCents: 4999 }; };   // a 40 ms query

const time = async (label) => {
  const t = performance.now();
  await cache.getOrLoad('product:7', loadFromDatabase, { ttlSec: 60 });
  console.log(label.padEnd(12), `${(performance.now() - t).toFixed(1)} ms`);
};
await time('miss');
await time('hit');
await time('hit');
console.log('stats:', cache.stats, '| TTL:', await redis.ttl('cache:product:7'), 's');
await redis.quit();
