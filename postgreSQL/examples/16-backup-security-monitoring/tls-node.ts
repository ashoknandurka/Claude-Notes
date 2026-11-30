// TLS options in node-postgres, tested against a hostssl-only server (chapter 16.9).
// Run: PGHOST=<server ip> PGSSLROOTCERT=tls/ca.crt npx tsx tls-node.ts
import { readFileSync } from 'node:fs';
import pg from 'pg';
const ca = readFileSync(process.env.PGSSLROOTCERT ?? 'tls/ca.crt', 'utf8');
async function attempt(label: string, config: pg.ClientConfig) {
  const c = new pg.Client({ user: 'postgres', password: 'pw', database: 'postgres', ...config });
  try {
    await c.connect();
    const { rows: [r] } = await c.query('SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()');
    console.log(label.padEnd(44), 'ok', r);
  } catch (e: any) { console.log(label.padEnd(44), 'FAILED:', e.message); }
  finally { await c.end().catch(() => {}); }
}
await attempt('no ssl', { host: process.env.PGHOST! });
await attempt('ssl: true (verify against system CAs)', { host: process.env.PGHOST!, ssl: true });
await attempt('ssl: { rejectUnauthorized: false }', { host: process.env.PGHOST!, ssl: { rejectUnauthorized: false } });
await attempt('ssl: { ca, servername: db.internal }', { host: process.env.PGHOST!, ssl: { ca, servername: 'db.internal' } });
await attempt('ssl: { ca } but host is the IP', { host: process.env.PGHOST!, ssl: { ca } });
await attempt('connectionString ...?sslmode=require', { connectionString: `postgresql://postgres:pw@${process.env.PGHOST}/postgres?sslmode=require` });
await attempt('connectionString ...?sslmode=no-verify', { connectionString: `postgresql://postgres:pw@${process.env.PGHOST}/postgres?sslmode=no-verify` });
