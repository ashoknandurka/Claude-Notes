// Recreates the schema (destroys all data in it). Uses OWNER_URL, never the API's role.
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
const dir = new URL('../db/', import.meta.url);
const client = new pg.Client({ connectionString: process.env.OWNER_URL });
await client.connect();
try {
  for (const f of (await readdir(dir)).filter((f) => /^0\d-.*\.sql$/.test(f)).sort()) {
    await client.query(await readFile(new URL(f, dir), 'utf8'));
  }
  console.log('schema recreated');
} finally { await client.end(); }
