// file: demos/shared-connection.mjs
// Two requests share one database connection. Request A runs a transaction that awaits something and then fails.
// Meanwhile request B saves an order. Does B's write survive A's rollback?
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { createSqliteDatabase } from '../src/shared/database.js';

const count = (db) => db.prepare("SELECT count(*) AS n FROM orders WHERE id = 'B'").get().n;
const insertB = (db) => db.prepare("INSERT INTO orders VALUES ('B', 'bob', 'paid', '{}')").run();

// 1. Hand-written BEGIN/ROLLBACK; B writes without a transaction.
{
  const { db } = createSqliteDatabase();
  const requestA = (async () => {
    db.exec('BEGIN');
    await sleep(10);                                    // e.g. waiting for another service
    db.exec('ROLLBACK');                                // A fails
  })();
  const requestB = (async () => { await sleep(5); insertB(db); })();
  await Promise.all([requestA, requestB]);
  console.log(`1. B writes outside any transaction:  B's order exists after A's rollback? ${count(db) === 1}`);
}

// 2. Both requests use database.transaction(), which runs transactions one after another.
{
  const database = createSqliteDatabase();
  const requestA = database.transaction(async () => { await sleep(10); throw new Error('A failed'); }).catch(() => {});
  const requestB = (async () => { await sleep(5); await database.transaction(async () => insertB(database.db)); })();
  await Promise.all([requestA, requestB]);
  console.log(`2. Every write in database.transaction: B's order exists after A's rollback? ${count(database.db) === 1}`);
}

// 3. What overlapping transactions on one connection do without the queue.
{
  const db = new DatabaseSync(':memory:');
  db.exec('BEGIN');
  try { db.exec('BEGIN'); } catch (err) { console.log(`3. A second BEGIN on the same connection: ${err.message}`); }
}
