// file: test/mongo.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mapDbError } from '../src/db-errors.js';
import { createMongoOrderService } from '../src/mongo/orders.service.js';
import { freshMongo } from './helpers.js';

let db, Product, Order, orders;
before(async () => {
  db = await freshMongo();
  ({ Product, Order } = db.models);
  orders = createMongoOrderService(db.conn, db.models);
});
after(() => db.drop());
const userId = '64b7f0c2a1b2c3d4e5f60001';

test('duplicate names fail on the unique index, and map to 409', async () => {
  await Product.create({ name: 'Lamp', priceInCents: 100, category: 'books' });
  const err = await Product.create({ name: 'LAMP', priceInCents: 100, category: 'books' }).catch((e) => e);
  assert.equal(err.code, 11000);
  const mapped = mapDbError(err);
  assert.equal(mapped.status, 409);
  assert.equal(mapped.constraint, 'nameLower');
});

test('schema validation: unknown fields throw, invalid values map to 422', async () => {
  await assert.rejects(Product.create({ name: 'X', priceInCents: 1, category: 'books', isAdmin: true }), /not in schema/);
  const err = await Product.create({ name: 'Y', priceInCents: -5, category: 'toys' }).catch((e) => e);
  assert.equal(mapDbError(err).status, 422);
});

test('a placed order embeds a price snapshot and decrements stock atomically', async () => {
  const p = await Product.create({ name: 'Pen', priceInCents: 250, category: 'books', stock: 5 });
  const order = await orders.placeOrder(userId, [{ productId: p._id, quantity: 2 }]);
  assert.equal(order.totalInCents, 500);
  await Product.updateOne({ _id: p._id }, { priceInCents: 999 });                 // later price change
  assert.equal((await Order.findById(order._id).lean()).items[0].priceInCents, 250);
  assert.equal((await Product.findById(p._id).lean()).stock, 3);
});

test('10 concurrent buyers, 3 in stock: exactly 3 orders', async () => {
  const p = await Product.create({ name: 'Rare', priceInCents: 100, category: 'games', stock: 3 });
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => orders.placeOrder(userId, [{ productId: p._id, quantity: 1 }])));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3);
  assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'OUT_OF_STOCK'));
  assert.equal((await Product.findById(p._id).lean()).stock, 0);
  assert.equal(await Order.countDocuments({ 'items.productId': p._id }), 3);
});

test('a failure on the second item rolls back the first', async () => {
  const a = await Product.create({ name: 'A1', priceInCents: 100, category: 'music', stock: 5 });
  const b = await Product.create({ name: 'B1', priceInCents: 100, category: 'music', stock: 0 });
  const before = await Order.countDocuments();
  await assert.rejects(orders.placeOrder(userId, [{ productId: a._id, quantity: 1 }, { productId: b._id, quantity: 1 }]), { code: 'OUT_OF_STOCK' });
  assert.equal((await Product.findById(a._id).lean()).stock, 5);
  assert.equal(await Order.countDocuments(), before);
});

test('sanitizeFilter: an operator hidden in a value is rejected, and maps to 422', async () => {
  const fromUser = { $ne: null };                                  // for example from a JSON body
  const err = await Product.find({ name: fromUser }).lean().catch((e) => e);
  assert.equal(err.name, 'CastError');
  assert.equal(mapDbError(err).status, 422);
});

test('optimistic concurrency: a stale document cannot overwrite a newer save', async () => {
  const p = await Product.create({ name: 'Desk', priceInCents: 100, category: 'books', stock: 1 });
  const first = await Product.findById(p._id);
  const second = await Product.findById(p._id);
  first.stock = 7; await first.save();
  second.priceInCents = 200;
  await assert.rejects(second.save(), { name: 'VersionError' });
});
