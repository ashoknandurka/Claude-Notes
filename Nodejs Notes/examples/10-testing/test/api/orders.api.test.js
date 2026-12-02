// file: test/api/orders.api.test.js
// API tests: the real Express app, real HTTP, fake dependencies at the edges. Supertest needs no open port.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createCheckoutService } from '../../src/checkout/checkout.service.js';
import { createMemoryOrders } from '../../src/checkout/orders.repository.js';

let app, chargeResult;
beforeEach(() => {
  chargeResult = { status: 'succeeded', id: 'ch_1' };
  let n = 0;
  const checkout = createCheckoutService({
    orders: createMemoryOrders(),
    payments: { charge: async () => chargeResult, refund: async () => ({}) },
    coupons: { find: async () => null },
    newId: () => `o${++n}`,
  });
  app = createApp({ checkout });
});
const body = { items: [{ priceInCents: 1000, quantity: 2 }] };

test('POST /orders creates an order: 201, Location, totals', async () => {
  const res = await request(app)
    .post('/orders')
    .set('x-user-id', 'u1')
    .send(body)
    .expect(201)
    .expect('content-type', /json/);
  assert.equal(res.headers.location, '/orders/o1');
  assert.deepEqual([res.body.data.subtotal, res.body.data.tax, res.body.data.total], [2000, 360, 2360]);
});

test('the order can be read back by its owner only', async () => {
  await request(app).post('/orders').set('x-user-id', 'u1').send(body).expect(201);
  await request(app).get('/orders/o1').set('x-user-id', 'u1').expect(200);
  await request(app).get('/orders/o1').set('x-user-id', 'u2').expect(404);
});

test('error cases map to the right status and code', async () => {
  await request(app).post('/orders').send(body).expect(401);
  await request(app)
    .post('/orders')
    .set('x-user-id', 'u1')
    .send({ items: [] })
    .expect(422, { error: { code: 'EMPTY_CART', message: 'The cart is empty' } });
  await request(app)
    .post('/orders')
    .set('x-user-id', 'u1')
    .send({ ...body, couponCode: 'X' })
    .expect(422);
  await request(app)
    .post('/orders')
    .set('x-user-id', 'u1')
    .set('content-type', 'application/json')
    .send('{"items":')
    .expect(400);
  chargeResult = { status: 'declined', id: null };
  await request(app).post('/orders').set('x-user-id', 'u1').send(body).expect(402);
});
