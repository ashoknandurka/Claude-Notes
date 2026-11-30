// Background worker: expires unpaid orders and delivers outbox messages. Run as many as you like.
import { pool } from './db.js';
import { expireOrders } from './orders.js';
import { processOutbox } from './outbox.js';
let running = true;
for (const s of ['SIGTERM', 'SIGINT'] as const) process.once(s, () => { running = false; });
while (running) {
  try {
    const n = await expireOrders() + await processOutbox(async (m) => console.log('deliver', m.id, m.topic, m.payload));
    if (!n) await new Promise((r) => setTimeout(r, 1000));
  } catch (e) { console.error('[worker]', e); await new Promise((r) => setTimeout(r, 1000)); }
}
await pool.end();
