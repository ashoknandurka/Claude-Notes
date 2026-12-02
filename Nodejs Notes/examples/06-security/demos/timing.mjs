// file: demos/timing.mjs
// Can an attacker tell which emails have accounts from the response time?
import { hashPassword, verifyPassword } from '../src/lib/passwords.js';

const users = new Map([['asha@example.com', await hashPassword('correct horse battery')]]);
const dummy = await hashPassword('dummy password for unknown users');

async function naiveLogin(email, password) {
  const hash = users.get(email);
  if (!hash) return false;                         // returns immediately: fast
  return verifyPassword(password, hash);          // slow
}
async function safeLogin(email, password) {
  const ok = await verifyPassword(password, users.get(email) ?? dummy);   // always one hash
  return users.has(email) && ok;
}
async function median(fn, email) {
  const times = [];
  for (let i = 0; i < 15; i++) { const t = performance.now(); await fn(email, 'wrong password'); times.push(performance.now() - t); }
  return times.sort((a, b) => a - b)[7];
}
for (const [label, fn] of [['naive', naiveLogin], ['safe ', safeLogin]]) {
  const known = await median(fn, 'asha@example.com');
  const unknown = await median(fn, 'nobody@example.com');
  console.log(`${label}: existing user ${known.toFixed(1)} ms, unknown user ${unknown.toFixed(1)} ms`);
}
