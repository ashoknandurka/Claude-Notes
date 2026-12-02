// file: streams/csv-import.mjs
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

// Splits text into lines. A chunk can end anywhere, even inside a character.
export const splitLines = () => {
  const decoder = new TextDecoder();
  let rest = '';
  return new Transform({
    readableObjectMode: true,
    transform(chunk, _enc, cb) {
      const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
      rest = lines.pop();                                // maybe incomplete: keep it
      for (const line of lines) this.push(line.replace(/\r$/, ''));
      cb();
    },
    flush(cb) {
      rest += decoder.decode();
      if (rest) this.push(rest.replace(/\r$/, ''));      // last line without a newline
      cb();
    },
  });
};
export const toProduct = () => {
  let line = 0;
  return new Transform({
    objectMode: true,
    transform(text, _enc, cb) {
      line++;
      if (line === 1 || text === '') return cb();        // header and blank lines
      const [name, price, ...extra] = text.split(',');
      if (!name || extra.length > 0 || !/^\d{1,9}(\.\d{1,2})?$/.test(price ?? '')) {
        return cb(new Error(`line ${line}: invalid product`));
      }
      cb(null, { name, priceInCents: Math.round(Number(price) * 100) });
    },
  });
};
export async function importProducts(source, saveBatch, batchSize = 2) {
  let saved = 0;
  await pipeline(source, splitLines(), toProduct(), async (rows) => {
    let batch = [];
    const flush = async () => { if (batch.length) { await saveBatch(batch); saved += batch.length; batch = []; } };
    for await (const row of rows) { batch.push(row); if (batch.length >= batchSize) await flush(); }
    await flush();
  });
  return saved;
}
if (import.meta.main) {
  const csv = Buffer.from('name,price\nKeyboard,49.99\nCafé mug,12.50\nMouse,19.99');
  const tinyChunks = Readable.from(Array.from(csv, (b) => Buffer.from([b])), { objectMode: false });
  console.log('saved', await importProducts(tinyChunks, async (b) => console.log('batch', b)));
  await importProducts(Readable.from(['name,price\nKeyboard,abc']), async () => {})
    .catch((e) => console.log('failed:', e.message));
}
