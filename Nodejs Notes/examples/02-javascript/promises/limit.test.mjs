// file: promises/limit.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { mapLimit } from './limit.mjs';

test('never exceeds the limit and reaches it', async () => {
  let active = 0, peak = 0;
  await mapLimit([...Array(20).keys()], 4, async () => {
    peak = Math.max(peak, ++active); await sleep(2); active--;
  });
  assert.equal(peak, 4);
});
test('keeps input order when later items finish first', async () => {
  assert.deepEqual(await mapLimit([30, 20, 1], 3, async (ms) => { await sleep(ms); return ms; }), [30, 20, 1]);
});
test('stops starting work after a failure', async () => {
  let started = 0;
  await assert.rejects(mapLimit([...Array(20).keys()], 2, async (i) => {
    started++; await sleep(2); if (i === 0) throw new Error('x');
  }), /x/);
  await sleep(30);
  assert.ok(started <= 4, `started ${started}`);
});
test('handles empty input and bad limits', async () => {
  assert.deepEqual(await mapLimit([], 3, async () => 1), []);
  await assert.rejects(mapLimit([1], 0, async () => 1), RangeError);
});
