// file: test/pg.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mapDbError } from '../src/db-errors.js';
import { createPgOrderService } from '../src/pg/orders.service.js';
import { withTransaction } from '../src/pg/transaction.js';
import { migrate } from '../src/pg/migrate.js';
import { createPool } from '../src/pg/pool.js';
import pg from 'pg';
import { freshPg } from './helpers.js';

let db, pool, orders;
before(async () => { db = await freshPg(); pool = db.pool; orders = createPgOrderService(pool); });
after(() => db.drop());
const product = async (name, stock = 5, price = 100) =>
  Number((await pool.query("INSERT INTO products (name, price_in_cents, category, stock) VALUES ($1, $2, 'books', $3) RETURNING id", [name, price, stock])).rows[0].id);

test('constraint violations map to client errors, without leaking values', async () => {
  await product('Lamp');
  const dup = mapDbError(await product('LAMP').catch((e) => e));
  assert.deepEqual([dup.status, dup.code, dup.constraint], [409, 'ALREADY_EXISTS', 'products_name_key']);
  assert.doesNotMatch(dup.message, /lamp/i);
  assert.equal(mapDbError(await product('Neg', -1).catch((e) => e)).status, 422);
  const fk = await pool.query("INSERT INTO orders (user_id, total_in_cents) VALUES (1, 0) RETURNING id").then(async ({ rows }) =>
    pool.query('INSERT INTO order_items VALUES ($1, 999999, $2, 1, 1)', [rows[0].id, 'x']).catch((e) => e));
  assert.equal(mapDbError(fk).code, 'REFERENCE_MISSING');
  assert.equal(mapDbError(await pool.query('SELECT $1::int', ['abc']).catch((e) => e)).status, 422);
});

test('transactions: a failure in the middle rolls everything back', async () => {
  const a = await product('A', 5), b = await product('B', 0);
  await assert.rejects(orders.placeOrder(1, [{ productId: a, quantity: 1 }, { productId: b, quantity: 1 }]), { code: 'OUT_OF_STOCK' });
  assert.equal((await pool.query('SELECT stock FROM products WHERE id = $1', [a])).rows[0].stock, 5);
});

test('20 concurrent buyers, 3 in stock: exactly 3 orders, stock never negative', async () => {
  const id = await product('Rare', 3);
  const results = await Promise.allSettled(Array.from({ length: 20 }, () => orders.placeOrder(1, [{ productId: id, quantity: 1 }])));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3);
  assert.equal((await pool.query('SELECT stock FROM products WHERE id = $1', [id])).rows[0].stock, 0);
  assert.equal(Number((await pool.query('SELECT count(*) FROM order_items WHERE product_id = $1', [id])).rows[0].count), 3);
});

test('opposite item order in concurrent orders does not deadlock', async () => {
  const x = await product('X', 100), y = await product('Y', 100);
  const runs = Array.from({ length: 10 }, (_, i) => orders.placeOrder(1, i % 2
    ? [{ productId: x, quantity: 1 }, { productId: y, quantity: 1 }]
    : [{ productId: y, quantity: 1 }, { productId: x, quantity: 1 }]));
  assert.equal((await Promise.allSettled(runs)).filter((r) => r.status === 'fulfilled').length, 10);
});

test('serializable conflicts are retried automatically', async () => {
  await pool.query('CREATE TABLE IF NOT EXISTS counters (id int PRIMARY KEY, n int)');
  await pool.query('INSERT INTO counters VALUES (1, 0) ON CONFLICT DO NOTHING');
  let attempts = 0;
  const bump = () => withTransaction(pool, async (c) => {
    attempts++;
    const { rows } = await c.query('SELECT n FROM counters WHERE id = 1');
    await new Promise((r) => setTimeout(r, 20));                    // both read before either writes
    await c.query('UPDATE counters SET n = $1 WHERE id = 1', [rows[0].n + 1]);
  }, { isolation: 'SERIALIZABLE', retries: 5 });
  await Promise.all([bump(), bump(), bump()]);
  assert.equal((await pool.query('SELECT n FROM counters WHERE id = 1')).rows[0].n, 3);   // no lost update
  assert.ok(attempts > 3, `expected retries, got ${attempts} attempts`);
});

test('migrations run once, even when started concurrently', async () => {
  const results = await Promise.all([migrate(pool, { log: () => {} }), migrate(pool, { log: () => {} })]);
  assert.deepEqual(results, [[], []]);
  assert.equal(Number((await pool.query("SELECT count(*) FROM schema_migrations")).rows[0].count), 3);
});

test('a client that is never released starves the pool, and the next caller times out', async () => {
  const small = createPool(db.url, { max: 2, connectionTimeoutMillis: 300 });
  try {
    const leaked = [await small.connect(), await small.connect()];   // two clients taken, never released
    const err = await small.query('SELECT 1').catch((e) => e);
    assert.match(err.message, /timeout exceeded when trying to connect/);
    assert.equal(mapDbError(err).status, 503);
    leaked.forEach((c) => c.release());
  } finally { await small.end(); }
});

test('statement_timeout cancels slow queries', async () => {
  const quick = createPool(db.url, { statement_timeout: 100 });
  try {
    const err = await quick.query('SELECT pg_sleep(2)').catch((e) => e);
    assert.equal(err.code, '57014');
    assert.equal(mapDbError(err).code, 'TIMEOUT');
  } finally { await quick.end(); }
});

test('an unreachable database is a 503', async () => {
  const dead = createPool('postgres://dev:dev@127.0.0.1:1/none', { connectionTimeoutMillis: 500 });
  const err = await dead.query('SELECT 1').catch((e) => e);
  assert.equal(mapDbError(err).status, 503);
  await dead.end();
});

test('two instances migrating an empty database at once: each migration is applied exactly once', async () => {
  const name = `shop_migrate_${process.pid}`;
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(process.env.DATABASE_URL); url.pathname = `/${name}`;
  const pools = [createPool(url.href), createPool(url.href)];          // like two containers starting together
  try {
    const results = await Promise.all(pools.map((p) => migrate(p, { log: () => {} })));
    assert.deepEqual(results.map((r) => r.length).sort(), [0, 3]);
  } finally {
    await Promise.all(pools.map((p) => p.end()));
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  }
});

test('an idle connection killed by the server does not crash the process', async () => {
  const victim = createPool(db.url, { max: 1 });
  const { rows } = await victim.query('SELECT pg_backend_pid() AS pid');      // the connection stays idle in the pool
  await pool.query('SELECT pg_terminate_backend($1)', [rows[0].pid]);         // like a failover or a proxy timeout
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await victim.query('SELECT 1 AS ok')).rows[0].ok, 1);         // the pool replaced the connection
  await victim.end();
});
