// file: src/pg/transaction.js
const RETRYABLE = new Set(['40001', '40P01']);   // serialization failure, deadlock

// Runs fn(client) in a transaction. Commits if fn succeeds, rolls back if it throws,
// and retries the whole function when PostgreSQL asks for it.
export async function withTransaction(pool, fn, { isolation = 'READ COMMITTED', retries = 3 } = {}) {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});      // the connection may already be broken
      if (!RETRYABLE.has(err.code) || attempt > retries) throw err;
      await new Promise((r) => setTimeout(r, Math.random() * 20 * 2 ** attempt));   // jittered backoff
    } finally {
      client.release();                                    // always: a leaked client is lost to the pool for good
    }
  }
}
