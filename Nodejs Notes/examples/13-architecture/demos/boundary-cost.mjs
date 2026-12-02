// file: demos/boundary-cost.mjs
// The same catalog lookup as a function call inside the monolith, and as an HTTP call to a "catalog service"
// on the same machine (the best case for a network call: no real network in between).
import http from 'node:http';
import { createCatalog, createMemoryProductRepository } from '../src/modules/catalog/index.js';
import { createMemoryDatabase } from '../src/shared/database.js';
import { seed } from '../src/seed.js';

const catalog = createCatalog({ products: createMemoryProductRepository(createMemoryDatabase()) });
await seed(catalog);
const ids = ['kb-1', 'dock-1'];

// The catalog "service": the same module behind HTTP.
const server = http.createServer(async (req, res) => {
  const products = await catalog.getProducts(new URL(req.url, 'http://x').searchParams.getAll('id'));
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify([...products.values()]));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/products?id=kb-1&id=dock-1`;
const agent = new http.Agent({ keepAlive: true });
const overHttp = () => new Promise((resolve, reject) => {
  http.get(url, { agent }, (res) => { let body = ''; res.on('data', (d) => (body += d)).on('end', () => resolve(JSON.parse(body))); })
    .on('error', reject);
});

async function measure(label, fn, n) {
  for (let i = 0; i < 200; i++) await fn();                       // warm up
  const start = performance.now();
  for (let i = 0; i < n; i++) await fn();
  const us = ((performance.now() - start) / n) * 1000;
  console.log(`${label.padEnd(24)} ${us.toFixed(1).padStart(8)} µs per call`);
  return us;
}

const a = await measure('in-process call', () => catalog.getProducts(ids), 20_000);
const b = await measure('HTTP, localhost, keep-alive', overHttp, 2_000);
console.log(`HTTP is about ${Math.round(b / a)}x slower, before any real network, TLS, retries or auth`);

server.close();
agent.destroy();
try { await overHttp(); } catch (err) { console.log(`catalog service stopped: ${err.code}; the in-process call cannot fail this way`); }
