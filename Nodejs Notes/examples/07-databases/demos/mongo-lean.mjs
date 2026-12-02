// file: demos/mongo-lean.mjs
import { seedMongo } from './mongo-seed.js';
const { conn, Product } = await seedMongo();

async function measure(label, run) {
  await run();                                                // warm up
  globalThis.gc?.();
  const heap0 = process.memoryUsage().heapUsed, t = performance.now();
  const rows = await run();
  const ms = performance.now() - t, mb = (process.memoryUsage().heapUsed - heap0) / 2 ** 20;
  console.log(label.padEnd(30), `${rows.length} rows  ${ms.toFixed(0).padStart(4)} ms  ~${mb.toFixed(0)} MB heap`, rows[0].constructor.name);
  return rows;
}
await measure('documents (default)', () => Product.find().limit(20_000));
await measure('lean()', () => Product.find().limit(20_000).lean());
await measure('lean() + projection', () => Product.find({}, { name: 1, priceInCents: 1 }).limit(20_000).lean());
await conn.close();
