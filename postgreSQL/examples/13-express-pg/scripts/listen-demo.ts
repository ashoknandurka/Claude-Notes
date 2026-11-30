// LISTEN / NOTIFY: a dedicated Client (not a pooled one) receives notifications.
// Run: npx tsx scripts/listen-demo.ts
import pg from 'pg';

const listener = new pg.Client({ connectionString: process.env.DATABASE_URL });
await listener.connect();
listener.on('notification', (msg) => {
  console.log('received', msg.channel, JSON.parse(msg.payload ?? '{}'));
});
await listener.query('LISTEN stock_changed');

// Somebody else (another process, a trigger) sends a notification:
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await pool.query(`SELECT pg_notify('stock_changed', json_build_object('productId', $1::int, 'stock', $2::int)::text)`, [3, 0]);

await new Promise((r) => setTimeout(r, 200));     // give the notification time to arrive
await listener.end();
await pool.end();
