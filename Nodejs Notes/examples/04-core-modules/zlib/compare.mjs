// file: zlib/compare.mjs
import zlib from 'node:zlib';
import { promisify } from 'node:util';
const products = JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({
  id: i, name: `Product ${i}`, price: (i * 37) % 10_000, category: ['books', 'games', 'music'][i % 3], inStock: i % 7 !== 0,
})));
const input = Buffer.from(products);
const algos = {
  'gzip   (level 6) ': [promisify(zlib.gzip), {}],
  'gzip   (level 1) ': [promisify(zlib.gzip), { level: 1 }],
  'brotli (quality 4)': [promisify(zlib.brotliCompress), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }],
  'brotli (default 11)': [promisify(zlib.brotliCompress), {}],
  'zstd   (default) ': [promisify(zlib.zstdCompress), {}],
};
console.log(`input ${(input.length / 1024).toFixed(0)} KB`);
for (const [name, [fn, opts]] of Object.entries(algos)) {
  await fn(input, opts);                                        // warm up
  const t = performance.now();
  const out = await fn(input, opts);
  console.log(name.padEnd(20), `${(out.length / 1024).toFixed(0).padStart(4)} KB  ${(input.length / out.length).toFixed(1).padStart(4)}x  ${(performance.now() - t).toFixed(1).padStart(6)} ms`);
}
