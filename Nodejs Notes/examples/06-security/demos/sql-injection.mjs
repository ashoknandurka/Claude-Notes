// file: demos/sql-injection.mjs
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, role TEXT);
         INSERT INTO users (email, role) VALUES ('asha@example.com', 'customer'), ('admin@example.com', 'admin');`);

const input = "nobody@example.com' OR '1'='1";                  // typed into a login or search form

const concatenated = db.prepare(`SELECT email, role FROM users WHERE email = '${input}'`).all();
console.log('string concatenation returns:', concatenated);

const parameterized = db.prepare('SELECT email, role FROM users WHERE email = ?').all(input);
console.log('parameter returns          :', parameterized);

// Identifiers (column names) cannot be parameters: use an allow-list.
const SORTABLE = { email: 'email', role: 'role' };
const sort = 'email; DROP TABLE users';
console.log('allow-listed sort column   :', SORTABLE[sort] ?? 'rejected');
