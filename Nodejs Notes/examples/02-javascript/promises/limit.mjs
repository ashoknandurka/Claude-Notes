// file: promises/limit.mjs
import { setTimeout as sleep } from 'node:timers/promises';

export async function mapLimit(items, limit, fn) {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError('limit must be a positive integer');
  const results = new Array(items.length);
  let next = 0;
  let failed = false;

  async function worker() {
    while (next < items.length && !failed) {
      const i = next++;                        // no await between check and increment
      try {
        results[i] = await fn(items[i], i);
      } catch (err) {
        failed = true;                         // other workers stop taking items
        throw err;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

if (import.meta.main) {
  let active = 0, peak = 0;
  const query = async (id) => {
    peak = Math.max(peak, ++active);
    await sleep(20);
    active--;
    return id * 2;
  };
  const ids = Array.from({ length: 50 }, (_, i) => i);
  const t = performance.now();
  const out = await mapLimit(ids, 10, query);
  console.log({ peak, inOrder: out.every((v, i) => v === i * 2), ms: Math.round(performance.now() - t) });
}
