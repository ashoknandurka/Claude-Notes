// file: test/repository.contract.test.js
// One contract, run against every implementation: the proof that the repositories are interchangeable (section 7.11).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryDatabase, createSqliteDatabase } from '../src/shared/database.js';
import { createMemoryProductRepository, createSqliteProductRepository } from '../src/modules/catalog/index.js';
import { createMemoryOrderRepository, createSqliteOrderRepository } from '../src/modules/orders/index.js';

const backends = {
  memory: () => { const db = createMemoryDatabase(); return { db, products: createMemoryProductRepository(db), orders: createMemoryOrderRepository(db) }; },
  sqlite: () => { const db = createSqliteDatabase(); return { db, products: createSqliteProductRepository(db), orders: createSqliteOrderRepository(db) }; },
};
const keyboard = { id: 'kb-1', name: 'Keyboard', priceCents: 8_999, weightGrams: 1_200, stock: 3 };
const order = { id: 'o-1', customerId: 'alice', status: 'pending_payment', lines: [{ productId: 'kb-1', quantity: 1 }], totalCents: 8_999 };

for (const [name, create] of Object.entries(backends)) {
  describe(`${name} repositories`, () => {
    test('products: find by ids, skipping unknown ones', async () => {
      const { products } = create();
      await products.add(keyboard);
      assert.deepEqual(await products.findByIds(['kb-1', 'nope']), [keyboard]);
    });

    test('products: stock never goes below zero', async () => {
      const { products } = create();
      await products.add(keyboard);
      assert.equal(await products.decrementStock('kb-1', 2), true);
      assert.equal(await products.decrementStock('kb-1', 2), false);
      assert.equal(await products.decrementStock('nope', 1), false);
      await products.incrementStock('kb-1', 5);
      assert.equal((await products.findByIds(['kb-1']))[0].stock, 6);
    });

    test('products: returned objects are copies', async () => {
      const { products } = create();
      await products.add(keyboard);
      (await products.findByIds(['kb-1']))[0].stock = 999;
      assert.equal((await products.findByIds(['kb-1']))[0].stock, 3);
    });

    test('orders: save, find, update', async () => {
      const { orders } = create();
      assert.equal(await orders.findById('o-1'), null);
      await orders.save(order);
      assert.deepEqual(await orders.findById('o-1'), order);
      await orders.save({ ...order, status: 'paid' });
      assert.equal((await orders.findById('o-1')).status, 'paid');
    });

    test('transaction: all writes or none', async () => {
      const { db, products, orders } = create();
      await products.add(keyboard);
      await assert.rejects(db.transaction(async () => {
        await products.decrementStock('kb-1', 1);
        await orders.save(order);
        throw new Error('boom');
      }), /boom/);
      assert.equal((await products.findByIds(['kb-1']))[0].stock, 3);
      assert.equal(await orders.findById('o-1'), null);
      assert.equal(await db.transaction(async () => { await orders.save(order); return 'ok'; }), 'ok');
      assert.ok(await orders.findById('o-1'));
    });
  });
}
