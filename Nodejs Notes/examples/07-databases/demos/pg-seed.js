// file: demos/pg-seed.js
// Creates demo data in a new database: 2,000 products, 500 orders with 3 items each.
import pg from 'pg';
import { createPool } from '../src/pg/pool.js';
import { migrate } from '../src/pg/migrate.js';

export async function seedPg(name = 'shop_demo') {
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(process.env.DATABASE_URL); url.pathname = `/${name}`;
  const pool = createPool(url.href);
  await migrate(pool, { log: () => {} });
  await pool.query(`INSERT INTO products (name, price_in_cents, category, stock)
    SELECT 'Product ' || g, (g * 37) % 20000, (ARRAY['books','games','music','electronics'])[1 + g % 4], 100
    FROM generate_series(1, 2000) g`);
  await pool.query(`INSERT INTO orders (user_id, total_in_cents) SELECT 1 + g % 50, 0 FROM generate_series(1, 500) g`);
  await pool.query(`INSERT INTO order_items SELECT o.id, 1 + (o.id * 3 + k) % 2000, 'item', 100, 1
    FROM orders o, generate_series(0, 2) k`);
  await pool.query('ANALYZE');
  return { pool, url: url.href };
}
