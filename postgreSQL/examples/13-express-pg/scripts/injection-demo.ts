// SQL injection, shown safely on a scratch table. Run: npx tsx scripts/injection-demo.ts
import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query('CREATE TEMP TABLE demo_users (id int, email text, is_admin boolean)');
await client.query(`INSERT INTO demo_users VALUES (1, 'asha@example.com', true), (2, 'ben@example.com', false)`);

const input = "nobody@example.com' OR '1'='1";          // what an attacker types into a form

// 1. VULNERABLE: the input becomes part of the SQL text
const bad = await client.query(`SELECT id, email FROM demo_users WHERE email = '${input}'`);
console.log('concatenated  ->', bad.rows);

// 2. SAFE: the input travels separately as a parameter value
const good = await client.query('SELECT id, email FROM demo_users WHERE email = $1', [input]);
console.log('parameterized ->', good.rows);

// 3. Without parameters pg uses the simple protocol, which runs several statements at once
const stacked = "x'; DROP TABLE demo_users; --";
await client.query(`SELECT id FROM demo_users WHERE email = '${stacked}'`);
const left = await client.query(`SELECT to_regclass('pg_temp.demo_users') AS still_there`);
console.log('after stacked ->', left.rows[0]);

// 4. With parameters (extended protocol) multiple statements are refused outright
try {
  await client.query('SELECT $1::int; SELECT 2', [1]);
} catch (err: any) {
  console.log('params + ;    ->', err.code, err.message);
}
await client.end();
