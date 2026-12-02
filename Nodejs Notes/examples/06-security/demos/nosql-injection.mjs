// file: demos/nosql-injection.mjs
// MongoDB-style queries: an object where a string was expected changes the meaning of the query.
import express from 'express';
import { Query } from 'mingo';                                 // evaluates MongoDB queries in memory
import { z } from 'zod';

const users = [{ email: 'asha@example.com', password: 'hash-a' }, { email: 'admin@example.com', password: 'hash-b' }];
const find = (filter) => new Query(filter).find(users).all().map((u) => u.email);

const app = express();
app.set('query parser', 'extended');                         // Express 4's default: parses a[b]=c into objects
app.use(express.json());
app.get('/users', (req, res) => res.json({ query: req.query, found: find({ email: req.query.email }) }));
app.post('/login', (req, res) => res.json({ found: find({ email: req.body.email, password: req.body.password }) }));
const safe = z.strictObject({ email: z.email(), password: z.string() });
app.post('/login-safe', (req, res) => {
  const r = safe.safeParse(req.body);
  res.status(r.success ? 200 : 422).json(r.success ? { found: find(r.data) } : { error: 'invalid input' });
});

const server = app.listen(0, async () => {
  const b = `http://localhost:${server.address().port}`;
  const post = (path, body) => fetch(b + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  console.log('?email[$ne]=x    ->', JSON.stringify(await (await fetch(`${b}/users?email[$ne]=x`)).json()));
  console.log('login with $ne   ->', JSON.stringify(await post('/login', { email: 'admin@example.com', password: { $ne: null } })));
  console.log('validated login  ->', JSON.stringify(await post('/login-safe', { email: 'admin@example.com', password: { $ne: null } })));
  server.close();
});
