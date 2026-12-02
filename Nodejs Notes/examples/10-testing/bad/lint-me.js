// file: bad/lint-me.js
// Code with bugs that ESLint finds without running it. `npm run lint` fails on purpose because of this file;
// `npx eslint src test` lints the rest.
import { readFileSync } from 'node:fs';

export async function loadPrices(ids, db) {
  let total = 0;
  const unused = 'debug';
  for (const id of ids) {
    const row = await db.query('SELECT price FROM products WHERE id = $1', [id]);
    if (row.price == '0') continue;
    total += row.price;
  }
  if (total === NaN) return 0;
  return total;
}

export function readConfig() {
  const config = { port: 3000, port: 4000 };
  const raw = readFileSync('/etc/shop.json', 'utf8');
  return { ...config, ...JSON.parse(raw) };
}

export function legacyBuffer(text) {
  return new Buffer(text);
}

export function compare(a) {
  if (a.status = 'paid') return true;
  return a === a;
}

export function unreachable() {
  return 1;
  console.log('never');
}

export const isAdmin = (user) => user.role = 'admin';
