// file: streams/csv-import.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Readable } from 'node:stream';
import { importProducts } from './csv-import.mjs';
const run = async (text, size, batchSize) => {
  const bytes = Buffer.from(text), chunks = [];
  for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, i + size));
  const batches = [];
  const saved = await importProducts(Readable.from(chunks), async (b) => { batches.push(b); }, batchSize);
  return { saved, batches };
};
const text = 'name,price\r\nCafé ₹,1.10\r\n\r\nB,2\r\nC,1.15';
for (const size of [1, 2, 3, 7, 1000]) {
  test(`same result with ${size}-byte chunks`, async () => {
    const r = await run(text, size, 2);
    assert.deepEqual(r.batches, [[{ name: 'Café ₹', priceInCents: 110 }, { name: 'B', priceInCents: 200 }],
      [{ name: 'C', priceInCents: 115 }]]);
    assert.equal(r.saved, 3);
  });
}
test('a trailing newline adds no row', async () => { assert.equal((await run('h,h\nA,1\n', 100, 5)).saved, 1); });
for (const bad of ['A,abc', 'A,', 'A', ',5', 'A,-1', 'A,0x10', 'A,1e3', 'A,1.005', 'A,1,2']) {
  test(`rejects "${bad}" with its line number`, async () => {
    await assert.rejects(run(`h,h\nA,1\n${bad}\n`, 4, 5), /line 3/);
  });
}
test('a failed save stops the import and destroys the source', async () => {
  const source = Readable.from((function* () { yield 'h,h\n'; for (;;) yield 'A,1\n'; })());
  await assert.rejects(importProducts(source, async () => { throw new Error('db down'); }), /db down/);
  assert.ok(source.destroyed);
});
