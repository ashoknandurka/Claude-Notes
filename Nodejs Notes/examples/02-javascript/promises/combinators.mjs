// file: promises/combinators.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const ok = (v, ms) => sleep(ms, v);
const bad = async (m, ms) => { await sleep(ms); throw new Error(m); };
const show = (label, p) => p.then(
  (v) => console.log(label, 'fulfilled', JSON.stringify(v)),
  (e) => console.log(label, 'rejected ', e.name, '|', e.message || e.errors?.length));

await show('all        ', Promise.all([ok('a', 20), ok('b', 10)]));
await show('all  (bad) ', Promise.all([ok('a', 20), bad('db down', 10)]));
await show('allSettled ', Promise.allSettled([ok('a', 5), bad('db down', 10)])
  .then((rs) => rs.map((r) => r.status)));
await show('race       ', Promise.race([ok('slow', 20), bad('fast error', 5)]));
await show('any        ', Promise.any([ok('slow', 20), bad('fast error', 5)]));
await show('any  (bad) ', Promise.any([bad('x', 5), bad('y', 5)]));
await show('all  empty ', Promise.all([]));
await show('any  empty ', Promise.any([]));
