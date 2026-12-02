// file: snippets/async.mjs   Promise combinators, timeouts, cancellation, events as promises.
import { once } from 'node:events';
import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';

const ok = (v, ms) => sleep(ms).then(() => v);
const fail = (msg, ms) => sleep(ms).then(() => { throw new Error(msg); });

console.log('all       ', await Promise.all([ok('a', 10), ok('b', 5)]));
console.log('allSettled', (await Promise.allSettled([ok('a', 5), fail('x', 5)])).map((r) => r.status));
console.log('any       ', await Promise.any([fail('x', 1), ok('b', 5)]));
console.log('race      ', await Promise.race([ok('slow', 50), ok('fast', 5)]));

// Timeout any fetch-like operation that accepts a signal.
try {
  await sleep(1_000, null, { signal: AbortSignal.timeout(20) });
} catch (err) { console.log('timeout   ', err.name); }

// Cancel from outside, e.g. when the client disconnects.
const controller = new AbortController();
setTimeout(() => controller.abort(new Error('client went away')), 10);
try { await sleep(1_000, null, { signal: controller.signal }); } catch (err) { console.log('abort     ', err.message); }

// A promise you resolve later.
const { promise, resolve } = Promise.withResolvers();
setTimeout(() => resolve('done'), 5);
console.log('resolvers ', await promise);

// Sync throw and async rejection handled the same way.
console.log('try       ', await Promise.try(() => { throw new Error('sync'); }).catch((e) => e.message));

// Wait for one event.
const ee = new EventEmitter();
setTimeout(() => ee.emit('ready', 42), 5);
console.log('once      ', await once(ee, 'ready'));

// Limit concurrency without a library: N workers pull from one iterator.
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  const it = items.entries();
  await Promise.all(Array.from({ length: limit }, async () => {
    for (const [i, item] of it) results[i] = await fn(item);
  }));
  return results;
}
let running = 0, peak = 0;
const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
  peak = Math.max(peak, ++running); await sleep(5); running--; return n * 10;
});
console.log('mapLimit  ', out, 'peak concurrency', peak);
