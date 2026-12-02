// file: test/contract.test.js
// One set of tests, three implementations: in memory (chapter 5), MongoDB and PostgreSQL.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createProductsRepository as createMemoryRepository } from '../../05-express/src/modules/products/products.repository.js';
import { createMongoProductsRepository } from '../src/mongo/products.repository.js';
import { createPgProductsRepository } from '../src/pg/products.repository.js';
import { freshMongo, freshPg } from './helpers.js';

const implementations = {
  memory: async () => ({ repo: createMemoryRepository(), drop: async () => {} }),
  mongodb: async () => { const db = await freshMongo(); return { repo: createMongoProductsRepository(db.models), drop: db.drop }; },
  postgresql: async () => { const db = await freshPg(); return { repo: createPgProductsRepository(db.pool), drop: db.drop }; },
};
const CATEGORIES = ['books', 'games', 'music', 'electronics'];

for (const [name, setup] of Object.entries(implementations)) {
  describe(`products repository: ${name}`, () => {
    let repo, drop;
    before(async () => { ({ repo, drop } = await setup()); });
    after(() => drop());

    test('insert returns the stored product, with an id and an ISO date', async () => {
      const p = await repo.insert({ name: 'Keyboard', priceInCents: 4999, category: 'electronics', stock: 3 });
      assert.equal(p.name, 'Keyboard');
      assert.equal(p.stock, 3);
      assert.ok(p.id !== undefined);
      assert.match(p.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.deepEqual(await repo.findById(p.id), p);
    });

    test('findByName ignores case; missing rows are null', async () => {
      assert.equal((await repo.findByName('KEYBOARD')).name, 'Keyboard');
      assert.equal(await repo.findByName('nothing'), null);
      assert.equal(await repo.findById(name === 'mongodb' ? '64b7f0c2a1b2c3d4e5f60718' : 999_999), null);
      assert.equal(await repo.findById('not-an-id'), null);
    });

    test('update changes only the given fields; remove deletes once', async () => {
      const p = await repo.insert({ name: 'Mouse', priceInCents: 1999, category: 'electronics', stock: 9 });
      const u = await repo.update(p.id, { priceInCents: 1499 });
      assert.deepEqual({ ...u }, { ...p, priceInCents: 1499 });
      assert.equal(await repo.remove(p.id), true);
      assert.equal(await repo.remove(p.id), false);
      assert.equal(await repo.update(p.id, { stock: 1 }), null);
    });

    test('keyset pages cover every row exactly once, in order, for each sort', async () => {
      for (let i = 0; i < 40; i++) {
        await repo.insert({ name: `Item ${String(i).padStart(2, '0')}`, priceInCents: (i % 5) * 100, category: CATEGORIES[i % 4] });
      }
      for (const [sortField, direction] of [['createdAt', -1], ['createdAt', 1], ['priceInCents', 1], ['priceInCents', -1], ['name', 1]]) {
        const seen = [];
        let after;
        for (;;) {
          const page = await repo.list({ filters: {}, sortField, direction, after, limit: 7 });
          seen.push(...page);
          if (page.length < 7) break;
          const last = page.at(-1);
          after = { value: last[sortField], id: last.id };
        }
        const ids = seen.map((p) => String(p.id));
        assert.equal(new Set(ids).size, ids.length, `${sortField} ${direction}: duplicates`);
        assert.equal(ids.length, 41, `${sortField} ${direction}: count`);         // 40 + Keyboard
        const values = seen.map((p) => p[sortField]);
        const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0) * direction);
        assert.deepEqual(values, sorted, `${sortField} ${direction}: order`);
      }
    });

    test('filters: category, price range, and text that looks like a pattern', async () => {
      const rows = await repo.list({ filters: { category: 'books', minPrice: 100, maxPrice: 300 }, sortField: 'priceInCents', direction: 1, limit: 100 });
      assert.ok(rows.length > 0);
      assert.ok(rows.every((r) => r.category === 'books' && r.priceInCents >= 100 && r.priceInCents <= 300));
      assert.equal((await repo.list({ filters: { q: 'item 1' }, sortField: 'name', direction: 1, limit: 100 })).length, 10);
      assert.equal((await repo.list({ filters: { q: '.*' }, sortField: 'name', direction: 1, limit: 100 })).length, 0);
      assert.equal((await repo.list({ filters: { q: '%' }, sortField: 'name', direction: 1, limit: 100 })).length, 0);
    });
  });
}
