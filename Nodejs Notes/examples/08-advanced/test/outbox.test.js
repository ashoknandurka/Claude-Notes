// file: test/outbox.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { placeOrder, relayOutbox } from '../src/outbox/outbox.js';

let pool;
before(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query('DROP TABLE IF EXISTS outbox, shop_orders');
  await pool.query(await readFile(new URL('../src/outbox/schema.sql', import.meta.url), 'utf8'));
});
after(() => pool.end());

test('the order and its event are written together, or not at all', async () => {
  await placeOrder(pool, { email: 'a@example.com', total: 100 });
  await assert.rejects(placeOrder(pool, { email: null, total: 100 }));            // NOT NULL fails: no event either
  assert.equal(Number((await pool.query('SELECT count(*) FROM outbox')).rows[0].count), 1);
});

test('a crash after publishing re-publishes, and an idempotent publisher absorbs it', async () => {
  const published = new Map();                                // like BullMQ: same job id = same job
  const publish = async (e) => { published.set(e.id, (published.get(e.id) ?? 0) + 1); };
  await assert.rejects(relayOutbox(pool, publish, { crashAfterPublish: true }), /simulated crash/);
  assert.equal(await relayOutbox(pool, publish), 1);           // same event published again
  assert.equal(await relayOutbox(pool, publish), 0);           // now marked: nothing left
  assert.deepEqual([...published.values()], [2]);              // published twice, one id: consumers must deduplicate
});

test('two relays at once never take the same rows (SKIP LOCKED)', async () => {
  for (let i = 0; i < 50; i++) await placeOrder(pool, { email: `u${i}@example.com`, total: i });
  const seen = [];
  const slowPublish = async (e) => { seen.push(e.id); await new Promise((r) => setTimeout(r, 2)); };
  const counts = await Promise.all([relayOutbox(pool, slowPublish, { batchSize: 30 }), relayOutbox(pool, slowPublish, { batchSize: 30 })]);
  assert.equal(counts[0] + counts[1], 50);
  assert.equal(new Set(seen).size, seen.length);
});
