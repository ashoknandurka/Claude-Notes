// file: test/integration/orders.pg.test.js
// Integration test against a real PostgreSQL. Each test runs inside a transaction that is rolled back:
// tests stay independent and fast, and the database is left clean.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createPgOrders } from '../../src/checkout/orders.repository.js';

let pool, client, orders, admin, dbName;
before(async () => {
  // A database of its own. The first version used CREATE TABLE IF NOT EXISTS in the shared development database,
  // found an older "orders" table with other columns, kept it silently, and failed with confusing type errors.
  dbName = `test_orders_${process.pid}`;
  admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${dbName}`;
  pool = new pg.Pool({ connectionString: url.href, max: 2 });
  await pool.query(`CREATE TABLE orders (
    id text PRIMARY KEY, user_id text NOT NULL, total integer NOT NULL CHECK (total >= 0),
    payment_id text NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL)`);
});
beforeEach(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
  orders = createPgOrders(client); // the repository uses this transaction's client
});
afterEach(async () => {
  await client.query('ROLLBACK');
  client.release();
});
after(async () => {
  await pool.end();
  await admin.query(`DROP DATABASE ${dbName} WITH (FORCE)`);
  await admin.end();
});

const order = (id, paymentId = `ch_${id}`) => ({
  id,
  userId: 'u1',
  total: 2360,
  paymentId,
  createdAt: '2026-12-02T10:00:00.000Z',
});

test('saves and reads back an order, with types converted', async () => {
  assert.deepEqual(await orders.save(order('o1')), {
    id: 'o1',
    userId: 'u1',
    total: 2360,
    paymentId: 'ch_o1',
    createdAt: '2026-12-02T10:00:00.000Z',
  });
  assert.equal((await orders.findById('o1')).total, 2360);
  assert.equal(await orders.findById('missing'), null);
});

test('the database enforces what the code assumes', async () => {
  await orders.save(order('o2', 'ch_same'));
  await assert.rejects(orders.save(order('o3', 'ch_same')), { code: '23505' }); // one order per payment
});

test('each test starts from a clean state: o1 from the first test is gone', async () => {
  assert.equal(await orders.findById('o1'), null);
});
