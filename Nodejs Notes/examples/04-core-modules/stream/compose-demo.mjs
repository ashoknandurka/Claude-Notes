// file: stream/compose-demo.mjs
import { Readable, finished } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { PagedReader } from './paginated-readable.mjs';
import { BatchWriter } from './batch-writable.mjs';

const fetchPage = async (page) => (page < 5 ? Array.from({ length: 3 }, (_, i) => ({ id: page * 3 + i })) : []);
const saved = [];
await pipeline(
  new PagedReader(fetchPage),
  async function* (rows) { for await (const row of rows) if (row.id % 2 === 0) yield { ...row, even: true }; },
  new BatchWriter(async (batch) => saved.push(batch.length), { batchSize: 3 }),
);
console.log('batches saved:', saved);

const failing = new BatchWriter(async () => { throw new Error('db down'); }, { batchSize: 2 });
await pipeline(Readable.from([{ id: 1 }, { id: 2 }]), failing).catch((e) => console.log('pipeline failed:', e.message));

const s = Readable.from(['a']);
finished(s, (err) => console.log('finished callback, error:', err ?? null));
s.resume();
