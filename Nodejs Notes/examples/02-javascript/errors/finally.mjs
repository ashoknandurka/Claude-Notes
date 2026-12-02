// file: errors/finally.mjs
const pool = { used: 0, acquire() { this.used++; return { release: () => { this.used--; } }; } };
async function query(fail) {
  const conn = pool.acquire();
  try { if (fail) throw new Error('syntax error'); return 'rows'; }
  finally { conn.release(); }                  // runs on success, error and return
}
console.log(await query(false), 'in use:', pool.used);
await query(true).catch((e) => console.log(e.message, '| in use:', pool.used));
const bad = () => { try { throw new Error('real problem'); } finally { return 'hidden'; } };
console.log('return in finally swallows the error:', bad());
