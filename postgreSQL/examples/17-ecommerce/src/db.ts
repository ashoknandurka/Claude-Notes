import pg from 'pg';
import { z } from 'zod';

const env = z.object({
  DATABASE_URL: z.string().min(1), WEBHOOK_SECRET: z.string().min(8),
  PORT: z.coerce.number().default(3000), DB_POOL_MAX: z.coerce.number().default(10),
}).parse(process.env);
export const config = env;

pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number.parseInt(v, 10));
export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL, max: env.DB_POOL_MAX,
  connectionTimeoutMillis: 5_000, application_name: 'shop-ecommerce',
});
pool.on('error', (e) => console.error('[db] idle client error', e));
export type Db = pg.Pool | pg.PoolClient;

/** One client, one transaction; retries deadlocks and serialization failures (chapter 13.12). */
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>, maxAttempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const result = await fn(c);
      await c.query('COMMIT');
      return result;
    } catch (e: any) {
      await c.query('ROLLBACK').catch(() => {});
      if (!['40001', '40P01'].includes(e?.code) || attempt >= maxAttempts) throw e;
    } finally { c.release(); }
    await new Promise((r) => setTimeout(r, Math.random() * 20 * 2 ** attempt));
  }
}
