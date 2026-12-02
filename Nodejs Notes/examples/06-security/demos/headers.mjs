// file: demos/headers.mjs
import express from 'express';
import { securityHeaders } from '../src/middleware/security.js';
const app = express();
app.use(securityHeaders());
app.get('/', (req, res) => res.json({ ok: true }));
const server = app.listen(0, async () => {
  const res = await fetch(`http://localhost:${server.address().port}/`);
  for (const [k, v] of res.headers) if (!['date', 'connection', 'keep-alive', 'content-length', 'etag'].includes(k)) console.log(`${k}: ${v}`);
  server.close();
});
