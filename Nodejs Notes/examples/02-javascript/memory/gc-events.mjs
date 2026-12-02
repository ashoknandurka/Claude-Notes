// file: memory/gc-events.mjs
import { PerformanceObserver, constants } from 'node:perf_hooks';
const names = { [constants.NODE_PERFORMANCE_GC_MINOR]: 'minor (scavenge)',
  [constants.NODE_PERFORMANCE_GC_MAJOR]: 'major (mark-sweep-compact)',
  [constants.NODE_PERFORMANCE_GC_INCREMENTAL]: 'incremental step',
  [constants.NODE_PERFORMANCE_GC_WEAKCB]: 'weak callbacks' };
const seen = {};
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) {
    const s = (seen[names[e.detail.kind] ?? e.detail.kind] ??= { count: 0, maxMs: 0 });
    s.count++; s.maxMs = Math.max(s.maxMs, e.duration);
  }
}).observe({ entryTypes: ['gc'] });

let keep = [];
for (let round = 0; round < 60; round++) {
  for (let i = 0; i < 100_000; i++) { const tmp = { i, s: 'x' + i }; if (i % 20 === 0) keep.push(tmp); }
  if (round % 30 === 29) keep = [];
  await new Promise((r) => setImmediate(r));
}
await new Promise((r) => setTimeout(r, 20));
for (const [k, v] of Object.entries(seen)) console.log(k.padEnd(27), 'count', v.count, 'longest', v.maxMs.toFixed(1), 'ms');
