// Apply pending migrations from ./drizzle at deploy time (same as `drizzle-kit migrate`).
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './db.js';

try {
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('migrations applied');
} catch (err: any) {
  console.error('migration failed:', err.cause?.message ?? err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
