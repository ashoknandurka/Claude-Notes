import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });   // 1 connection: reuse is guaranteed

// ❌ Request A sets the tenant for the SESSION (the pooled connection), then returns it to the pool
async function requestA() {
  const c = await pool.connect();
  try {
    await c.query(`SET app.tenant_id = '1'`);
    return (await c.query('SELECT count(*)::int AS n FROM notes')).rows[0].n;
  } finally { c.release(); }
}
// Request B forgot to set a tenant: it should see nothing
async function requestB() {
  return (await pool.query('SELECT body FROM notes ORDER BY id')).rows.map((r) => r.body);
}
console.log('A (tenant 1) sees', await requestA(), 'notes');
console.log('B (no tenant) sees', await requestB());

// ✅ Tenant scoped to a transaction: set_config(..., true) disappears at COMMIT/ROLLBACK
async function withTenant<T>(tenantId: number, fn: (c: pg.PoolClient) => Promise<T>) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [String(tenantId)]);
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (e) { await c.query('ROLLBACK'); throw e; }
  finally { c.release(); }
}
await pool.query('RESET app.tenant_id');
console.log('\nwithTenant(2) sees', await withTenant(2, async (c) => (await c.query('SELECT body FROM notes')).rows.map((r) => r.body)));
console.log('next request (no tenant) sees', await requestB());
await pool.end();
