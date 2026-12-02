// file: zlib/http-compress.mjs
import http from 'node:http';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';

const body = JSON.stringify({ products: Array.from({ length: 3000 }, (_, i) => ({ id: i, name: `Item ${i}` })) });

function chooseEncoding(accept = '') {
  if (/\bbr\b/.test(accept)) return ['br', () => zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })];
  if (/\bgzip\b/.test(accept)) return ['gzip', () => zlib.createGzip()];
  return [null, null];
}
const server = http.createServer(async (req, res) => {
  const [encoding, create] = chooseEncoding(req.headers['accept-encoding']);
  res.setHeader('content-type', 'application/json');
  res.setHeader('vary', 'accept-encoding');                    // caches must keep one copy per encoding
  if (!encoding) return res.end(body);
  res.setHeader('content-encoding', encoding);
  await pipeline(Readable.from([body]), create(), res).catch(() => {});
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}`;
for (const accept of ['br, gzip', 'gzip', 'identity']) {
  const res = await new Promise((r) => http.get(url, { headers: { 'accept-encoding': accept } }, r));
  let size = 0; for await (const c of res) size += c.length;
  console.log(`accept ${accept.padEnd(8)} -> ${String(res.headers['content-encoding'] ?? 'none').padEnd(4)} ${size} bytes`);
}
const viaFetch = await fetch(url);
console.log('fetch decompresses automatically:', (await viaFetch.json()).products.length, 'products');
server.close();
