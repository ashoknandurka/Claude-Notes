// file: test/load-shedding.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadShedding } from '../src/load-shedding.js';
import { startApp } from './helpers.js';

test('requests beyond the in-flight limit get a fast 503 with Retry-After', async () => {
  const shedding = loadShedding({ maxInFlight: 5, maxEventLoopDelayMs: 10_000 });
  const app = await startApp({ shedding });
  try {
    const pending = Array.from({ length: 20 }, () => fetch(`${app.url}/slow-io`));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal((await fetch(`${app.url}/health/ready`)).status, 200);   // checked while the limit is reached
    const results = await Promise.all(pending);
    const counts = results.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] ?? 0) + 1 }), {});
    assert.deepEqual(counts, { 200: 5, 503: 15 });
    assert.equal(results.find((r) => r.status === 503).headers.get('retry-after'), '1');
    assert.equal(shedding.status().inFlight, 0);                     // every slot was released
  } finally { shedding.stop(); app.close(); }
});

test('a blocked event loop marks the process overloaded until it recovers', async () => {
  const shedding = loadShedding({ maxInFlight: 1000, maxEventLoopDelayMs: 50, sampleMs: 100 });
  try {
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(shedding.status().overloaded, false);
    const end = performance.now() + 300; while (performance.now() < end);   // block for 300 ms
    await new Promise((r) => setTimeout(r, 20));                            // the late timer has now run
    assert.equal(shedding.status().overloaded, true);
    await new Promise((r) => setTimeout(r, 250));                           // two normal ticks later
    assert.equal(shedding.status().overloaded, false);
  } finally { shedding.stop(); }
});
