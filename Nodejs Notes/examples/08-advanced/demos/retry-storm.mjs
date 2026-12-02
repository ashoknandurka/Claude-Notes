// file: demos/retry-storm.mjs
// 200 clients fail at the same moment and retry. When do the retries arrive at the server?
const clients = 200, baseMs = 100;
const histogram = (delays) => {
  const buckets = new Map();
  for (const d of delays) { const b = Math.floor(d / 25) * 25; buckets.set(b, (buckets.get(b) ?? 0) + 1); }
  return [...buckets].sort((a, b) => a[0] - b[0]).slice(0, 8).map(([b, n]) => `${String(b).padStart(3)}ms:${String(n).padStart(3)}`).join(' ');
};
const fixed = Array.from({ length: clients }, () => baseMs);
const exponential = Array.from({ length: clients }, () => baseMs * 2 ** 0);
const fullJitter = Array.from({ length: clients }, () => Math.random() * baseMs * 2);
console.log('fixed delay      ', histogram(fixed));
console.log('exponential only ', histogram(exponential));
console.log('full jitter      ', histogram(fullJitter));
const peak = (d) => Math.max(...[...d.reduce((m, x) => m.set(Math.floor(x / 25), (m.get(Math.floor(x / 25)) ?? 0) + 1), new Map()).values()]);
console.log(`peak per 25 ms: ${peak(fixed)} without jitter, ${peak(fullJitter)} with full jitter`);
