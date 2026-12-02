// file: src/pg/migrate.js
// A minimal migration runner: applies migrations/NNN-name.sql files in order, once each.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createPool } from './pool.js';

const DIR = path.join(import.meta.dirname, '../../migrations');
const LOCK_ID = 7_007;                     // any number shared by all instances of this app

export async function migrate(pool, { log = console.log } = {}) {
  const client = await pool.connect();
  try {
    // One runner at a time, even if several instances start together.
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const { rows } = await client.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((r) => r.name));
    const files = (await readdir(DIR)).filter((f) => /^\d{3}-[\w-]+\.sql$/.test(f)).sort();
    const applied = [];
    for (const file of files.filter((f) => !done.has(f))) {
      const sql = await readFile(path.join(DIR, file), 'utf8');
      await client.query('BEGIN');                      // each migration is all-or-nothing
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err.message}`, { cause: err });
      }
      applied.push(file);
      log(`applied ${file}`);
    }
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    client.release();
  }
}

if (import.meta.main) {
  const pool = createPool();
  try {
    const applied = await migrate(pool);
    console.log(applied.length ? `${applied.length} migration(s) applied` : 'database is up to date');
  } finally { await pool.end(); }
}
