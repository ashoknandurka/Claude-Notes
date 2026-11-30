// Read/write splitting: writes go to the primary, reads can go to a replica, which may lag behind.
import pg from 'pg';

const primary = new pg.Pool({ connectionString: process.env.PRIMARY_URL, max: 5 });
const replica = new pg.Pool({ connectionString: process.env.REPLICA_URL, max: 5 });

const stockOn = async (pool: pg.Pool) =>
  (await pool.query(`SELECT stock FROM app.products WHERE sku = 'KB-001'`)).rows[0].stock;

// Simulate lag: pause WAL replay on the replica (a long query or a slow network does the same)
await replica.query('SELECT pg_wal_replay_pause()');

await primary.query(`UPDATE app.products SET stock = stock - 1 WHERE sku = 'KB-001'`);
console.log('primary stock:', await stockOn(primary));
console.log('replica stock:', await stockOn(replica), '(stale: the user just bought one and sees the old number)');

// Read-your-writes: remember the primary's WAL position after the write, and only read from a replica
// that has replayed at least that far; otherwise read from the primary.
const { rows: [{ lsn }] } = await primary.query('SELECT pg_current_wal_lsn() AS lsn');
async function readStock(minLsn: string) {
  const { rows: [{ caught_up }] } = await replica.query(
    'SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS caught_up', [minLsn]);
  return caught_up ? { from: 'replica', stock: await stockOn(replica) } : { from: 'primary', stock: await stockOn(primary) };
}
console.log('read-your-writes while paused:', await readStock(lsn));

await replica.query('SELECT pg_wal_replay_resume()');
await new Promise((r) => setTimeout(r, 300));
console.log('read-your-writes after resume:', await readStock(lsn));
await primary.end(); await replica.end();
