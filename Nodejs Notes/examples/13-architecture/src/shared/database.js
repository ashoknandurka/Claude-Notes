// file: src/shared/database.js
// Two storage back ends with the same shape: { kind, transaction(fn), ...handles the repositories need }.
// transaction(fn) runs fn atomically: all of its writes are kept, or none.
import { DatabaseSync } from 'node:sqlite';

// Transactions on one connection must not overlap: a second BEGIN while the first is waiting on an await fails.
// A promise chain lets each transaction start only after the previous one has finished.
function serialized() {
  let tail = Promise.resolve();
  return (work) => {
    const run = tail.then(work);
    tail = run.catch(() => {});
    return run;
  };
}

export function createMemoryDatabase() {
  const state = { products: new Map(), orders: new Map() };
  const queue = serialized();
  return {
    kind: 'memory',
    state,
    transaction: (fn) => queue(async () => {
      const snapshot = structuredClone(state);
      try {
        return await fn();
      } catch (err) {
        for (const key of Object.keys(state)) state[key] = snapshot[key];   // roll back
        throw err;
      }
    }),
  };
}

export function createSqliteDatabase(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, price_cents INTEGER NOT NULL,
      weight_grams INTEGER NOT NULL, stock INTEGER NOT NULL CHECK (stock >= 0));
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, status TEXT NOT NULL, body TEXT NOT NULL);
  `);
  const queue = serialized();
  return {
    kind: 'sqlite',
    db,
    transaction: (fn) => queue(async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }),
    close: () => db.close(),
  };
}
