// One pool per process, plus small helpers for queries and transactions.
import pg from 'pg';
import { config } from './config.js';

const { Pool, types } = pg;

// bigint (int8) columns and count(*) arrive as strings by default. Our ids stay far below
// Number.MAX_SAFE_INTEGER, so parse them as numbers. numeric (money) stays a string on purpose.
types.setTypeParser(types.builtins.INT8, (value) => Number.parseInt(value, 10));
// date (no time, no zone) would become a JS Date at local midnight, shifted when sent as UTC JSON.
// Keep it as the 'YYYY-MM-DD' string PostgreSQL sent.
types.setTypeParser(types.builtins.DATE, (value) => value);

export const pool = new Pool({
  connectionString: config.DATABASE_URL,
  max: config.DB_POOL_MAX,
  idleTimeoutMillis: 30_000,                 // close idle connections after 30 s
  connectionTimeoutMillis: 2_000,            // fail fast when the pool is exhausted
  statement_timeout: 10_000,                 // server-side limit per statement (ms)
  idle_in_transaction_session_timeout: 30_000,
  application_name: 'shop-api',              // visible in pg_stat_activity
});

// An idle client can error (server restart, network). Without a listener, Node crashes.
pool.on('error', (err) => {
  console.error('[db] unexpected error on idle client', err);
});

/** Run one parameterized statement on any pooled connection, and log slow queries. */
export async function query<R extends pg.QueryResultRow = any>(
  text: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<R>> {
  const started = performance.now();
  try {
    return await pool.query<R>(text, params);
  } finally {
    const ms = performance.now() - started;
    if (ms >= config.DB_SLOW_QUERY_MS) {
      console.warn(`[db] slow query ${ms.toFixed(1)} ms: ${text.replace(/\s+/g, ' ').slice(0, 120)}`);
    }
  }
}

const RETRYABLE = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

type Isolation = 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';

/**
 * Run fn inside a transaction on ONE dedicated connection.
 * Rolls back on error, always releases the client, retries serialization failures and deadlocks.
 * fn may run more than once: keep side effects (emails, payments) out of it.
 */
export async function withTransaction<T>(
  fn: (tx: pg.PoolClient) => Promise<T>,
  { isolation = 'READ COMMITTED' as Isolation, maxAttempts = 3 } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err: any) {
      await client.query('ROLLBACK').catch(() => {});
      if (RETRYABLE.has(err?.code) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, Math.random() * 20 * 2 ** attempt));
        continue;
      }
      throw err;
    } finally {
      client.release();
    }
  }
}
