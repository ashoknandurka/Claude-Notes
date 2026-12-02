// file: test/helpers.js
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { connectMongo } from '../src/mongo/connection.js';
import { registerModels } from '../src/mongo/models.js';
import { createPool } from '../src/pg/pool.js';
import { migrate } from '../src/pg/migrate.js';

const suffix = () => randomBytes(4).toString('hex');

// A new, migrated PostgreSQL database per test file; dropped afterwards.
export async function freshPg(options) {
  const name = `shop_test_${suffix()}`;
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);           // name is generated, never user input
  await admin.end();
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${name}`;
  const pool = createPool(url.href, options);
  await migrate(pool, { log: () => {} });
  return {
    pool, url: url.href,
    async drop() {
      await pool.end();
      const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await c.connect();
      await c.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}

export async function freshMongo() {
  const conn = await connectMongo(process.env.MONGO_URL, { dbName: `shop_test_${suffix()}` });
  const models = registerModels(conn);
  await Promise.all(Object.values(models).map((m) => m.syncIndexes()));   // tests need the unique index to exist
  return { conn, models, async drop() { await conn.dropDatabase(); await conn.close(); } };
}
