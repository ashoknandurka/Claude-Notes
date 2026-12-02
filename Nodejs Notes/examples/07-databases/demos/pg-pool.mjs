// file: demos/pg-pool.mjs
// What pool size buys you: 50 requests, each running a 50 ms query.
import { createPool } from '../src/pg/pool.js';
import { seedPg } from './pg-seed.js';
const { pool: setup, url } = await seedPg('shop_pool_demo');
await setup.end();

for (const max of [1, 5, 10, 50]) {
  const pool = createPool(url, { max });
  await Promise.all(Array.from({ length: max }, () => pool.query('SELECT 1')));        // open the connections first
  const t = performance.now();
  await Promise.all(Array.from({ length: 50 }, () => pool.query('SELECT pg_sleep(0.05)')));
  console.log(`max ${String(max).padStart(2)}: 50 queries in ${Math.round(performance.now() - t)} ms, waiting at the peak: up to ${50 - max}`);
  await pool.end();
}
const pool = createPool(url);
const { rows } = await pool.query("SELECT setting AS max_connections FROM pg_settings WHERE name = 'max_connections'");
console.log('server max_connections:', rows[0].max_connections);
await pool.end();
