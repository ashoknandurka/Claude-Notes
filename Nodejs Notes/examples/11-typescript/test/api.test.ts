// file: test/api.test.ts
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.ts';
import { createMemoryProductRepository } from '../src/products/repository.ts';
import type { Product } from '../src/domain.ts';
import type { ApiResponse } from '../src/http/typed-route.ts';

let app: ReturnType<typeof createApp>;
beforeEach(() => { app = createApp({ products: createMemoryProductRepository() }); });
const keyboard = { name: 'Keyboard', price: 4999, category: 'electronics' };

test('admin creates a product; anyone reads it back', async () => {
  const created = await request(app).post('/products').set('x-role', 'admin').send(keyboard).expect(201);
  const body = created.body as ApiResponse<Product>;                 // response bodies are `any` until you say what they are
  assert.match(body.data.id, /^[0-9a-f-]{36}$/);
  assert.equal('tags' in body.data, false);                          // no "tags": undefined key (exactOptionalPropertyTypes)
  const read = await request(app).get(`/products/${body.data.id}`).expect(200);
  assert.deepEqual(read.body, body);
});

test('validation: types are checked at run time too', async () => {
  const res = await request(app).post('/products').set('x-role', 'admin').send({ ...keyboard, price: '4999', admin: true }).expect(422);
  const { error } = res.body as { error: { details: { path: string }[] } };
  const paths = error.details.map((d) => d.path).sort();
  assert.deepEqual(paths, ['body.', 'body.price']);                  // unknown key, and a string where a number was expected
  await request(app).get('/products/not-a-uuid').expect(422);
  await request(app).get('/products?limit=500').expect(422);
});

test('query strings are converted: limit arrives as a number', async () => {
  for (let i = 0; i < 3; i++) await request(app).post('/products').set('x-role', 'admin').send({ ...keyboard, name: `K${i}` });
  await request(app).post('/products').set('x-role', 'admin').send({ ...keyboard, name: 'Novel', category: 'books' });
  const res = await request(app).get('/products?limit=2&category=electronics').expect(200);
  assert.equal((res.body as ApiResponse<Product[]>).data.length, 2);
  const books = await request(app).get('/products?category=books').expect(200);
  assert.deepEqual((books.body as ApiResponse<Product[]>).data.map((p) => p.name), ['Novel']);
});

test('errors: 403 for customers, 404 for missing, 400 for broken JSON, 500 hides details', async () => {
  await request(app).post('/products').set('x-role', 'customer').send(keyboard).expect(403);
  await request(app).get('/products/00000000-0000-4000-8000-000000000000').expect(404);
  await request(app).post('/products').set('x-role', 'admin').set('content-type', 'application/json').send('{"name":').expect(400);
  const broken = createApp({ products: { ...createMemoryProductRepository(), list: async () => { throw new Error('db password=x'); } } });
  const res = await request(broken).get('/products').expect(500);
  assert.equal(JSON.stringify(res.body).includes('password'), false);
});
