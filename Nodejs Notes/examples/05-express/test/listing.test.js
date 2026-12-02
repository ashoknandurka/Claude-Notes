// file: test/listing.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startApp } from './helpers.js';
import { createProductsRepository } from '../src/modules/products/products.repository.js';

let app;
before(async () => {
  let t = Date.parse('2026-01-01T00:00:00Z');
  const repository = createProductsRepository({ now: () => new Date((t += 1000)) });
  const categories = ['books', 'games', 'music', 'electronics'];
  for (let i = 1; i <= 50; i++) {
    // Prices repeat on purpose: sorting by price needs the id as a tie-breaker.
    await repository.insert({ name: `Item ${String(i).padStart(2, '0')}`, priceInCents: (i % 10) * 100, category: categories[i % 4], stock: 1 });
  }
  app = await startApp({ repository });
});
after(() => app.close());

async function readAll(query) {
  const ids = [];
  let cursor = null, pages = 0;
  do {
    const qs = new URLSearchParams({ ...query, ...(cursor && { cursor }) });
    const res = await app.request('GET', `/api/v1/products?${qs}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    ids.push(...res.body.data.map((p) => p.id));
    cursor = res.body.page.nextCursor;
    pages++;
  } while (cursor);
  return { ids, pages };
}

test('cursor pages cover every row once, for every sort', async () => {
  for (const sort of ['-createdAt', 'createdAt', 'price', '-price', 'name']) {
    const { ids, pages } = await readAll({ limit: '7', sort });
    assert.equal(ids.length, 50, sort);
    assert.equal(new Set(ids).size, 50, sort);
    assert.equal(pages, 8, sort);
  }
});

test('the last page has no next cursor, even when it is exactly full', async () => {
  const { pages } = await readAll({ limit: '10' });
  assert.equal(pages, 5);
});

test('filters combine, and results respect them', async () => {
  const res = await app.request('GET', '/api/v1/products?category=books&minPrice=200&maxPrice=500&sort=price');
  const prices = res.body.data.map((p) => p.priceInCents);
  assert.ok(res.body.data.length > 0);
  assert.ok(res.body.data.every((p) => p.category === 'books' && p.priceInCents >= 200 && p.priceInCents <= 500));
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  const byPrice = (await app.request('GET', '/api/v1/products?sort=-price&limit=50')).body.data;
  assert.deepEqual(byPrice.map((p) => p.priceInCents), byPrice.map((p) => p.priceInCents).sort((a, b) => b - a));
  const q = await app.request('GET', '/api/v1/products?q=item%200');
  assert.equal(q.body.data.length, 9);
});

test('rejects bad query values instead of ignoring them', async () => {
  for (const qs of ['limit=0', 'limit=101', 'limit=abc', 'sort=password', 'sort=-', 'category=toys',
    'minPrice=500&maxPrice=100', 'cursor=garbage', 'minPrice=', 'limit=%20', 'minPrice=1e3', 'minPrice=-1']) {
    assert.equal((await app.request('GET', `/api/v1/products?${qs}`)).status, 422, qs);
  }
});

test('a cursor cannot be reused with a different sort', async () => {
  const first = await app.request('GET', '/api/v1/products?limit=5&sort=price');
  const res = await app.request('GET', `/api/v1/products?limit=5&sort=name&cursor=${first.body.page.nextCursor}`);
  assert.equal(res.status, 422);
});

test('repeated query keys become arrays, which validation rejects', async () => {
  assert.equal((await app.request('GET', '/api/v1/products?category=books&category=games')).status, 422);
});
