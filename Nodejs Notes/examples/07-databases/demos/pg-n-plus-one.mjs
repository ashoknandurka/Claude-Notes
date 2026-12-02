// file: demos/pg-n-plus-one.mjs
import { seedPg } from './pg-seed.js';
const { pool } = await seedPg();

// Count the round trips each approach makes.
let queries = 0;
const query = (...args) => { queries++; return pool.query(...args); };

async function run(label, load) {
  await load(); queries = 0;
  const t = performance.now();
  const orders = await load();
  console.log(label.padEnd(26), `${String(queries).padStart(3)} queries  ${(performance.now() - t).toFixed(1).padStart(6)} ms  orders ${orders.length}, items ${orders.reduce((n, o) => n + o.items.length, 0)}`);
}

// N+1: one query for the orders, then one per order for its items.
await run('N+1 (loop of queries)', async () => {
  const { rows: orders } = await query('SELECT id, user_id FROM orders ORDER BY id LIMIT 100');
  for (const o of orders) o.items = (await query('SELECT product_id, quantity FROM order_items WHERE order_id = $1', [o.id])).rows;
  return orders;
});

// Two queries: the orders, then all their items at once with = ANY($1).
await run('2 queries (= ANY)', async () => {
  const { rows: orders } = await query('SELECT id, user_id FROM orders ORDER BY id LIMIT 100');
  const { rows: items } = await query('SELECT order_id, product_id, quantity FROM order_items WHERE order_id = ANY($1)', [orders.map((o) => o.id)]);
  const byOrder = Map.groupBy(items, (i) => i.order_id);
  return orders.map((o) => ({ ...o, items: byOrder.get(o.id) ?? [] }));
});

// One query: the database builds the nested JSON.
await run('1 query (json_agg)', async () => {
  const { rows } = await query(`SELECT o.id, o.user_id,
      coalesce(json_agg(json_build_object('product_id', i.product_id, 'quantity', i.quantity)) FILTER (WHERE i.order_id IS NOT NULL), '[]') AS items
    FROM (SELECT id, user_id FROM orders ORDER BY id LIMIT 100) o LEFT JOIN order_items i ON i.order_id = o.id
    GROUP BY o.id, o.user_id ORDER BY o.id`);
  return rows;
});
await pool.end();
