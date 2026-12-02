// file: demos/cors.mjs
// CORS is enforced by browsers. A server sees every request; CORS only decides whether a page may read the answer.
import express from 'express';
import { corsPolicy } from '../src/middleware/security.js';

const app = express();
app.use(corsPolicy(['https://shop.example']));
app.delete('/orders/1', (req, res) => { console.log('   server handled DELETE from', req.get('origin')); res.status(204).end(); });

const server = app.listen(0, async () => {
  const url = `http://localhost:${server.address().port}/orders/1`;
  for (const origin of ['https://shop.example', 'https://evil.example']) {
    const pre = await fetch(url, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'DELETE' } });
    console.log(`preflight from ${origin}: ${pre.status}, allow-origin = ${pre.headers.get('access-control-allow-origin')}`);
  }
  console.log('a non-browser client ignores CORS completely:');
  await fetch(url, { method: 'DELETE', headers: { origin: 'https://evil.example' } });
  server.close();
});
