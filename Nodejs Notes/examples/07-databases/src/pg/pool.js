// file: src/pg/pool.js
import pg from 'pg';

export function createPool(connectionString = process.env.DATABASE_URL, options = {}) {
  const pool = new pg.Pool({
    connectionString,
    max: 10,                              // connections in this process; all processes together must fit max_connections
    idleTimeoutMillis: 30_000,            // close connections idle this long
    connectionTimeoutMillis: 5_000,       // wait at most 5 s for a free connection, then fail
    statement_timeout: 10_000,            // the server cancels any query running longer (error 57014)
    idle_in_transaction_session_timeout: 30_000,   // ends a session that forgot to COMMIT
    application_name: 'shop-api',         // visible in pg_stat_activity
    ...options,
  });
  // A connection that dies while idle emits 'error' on the pool. Without a listener, the process crashes.
  pool.on('error', (err) => console.error('pg pool: idle client error', err.message));
  return pool;
}
