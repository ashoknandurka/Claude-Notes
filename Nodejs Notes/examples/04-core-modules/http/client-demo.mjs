// file: http/client-demo.mjs
import http from 'node:http';
import { requestJson, HttpError } from './client.mjs';
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  if (req.url === '/payments' && req.method === 'POST') {
    const { amount } = JSON.parse(body);
    res.writeHead(amount > 0 ? 201 : 422, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(amount > 0 ? { id: 'pay_1', amount } : { error: 'INVALID_AMOUNT' }));
  }
  res.writeHead(204).end();
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
console.log(await requestJson(`${base}/payments`, { method: 'POST', body: { amount: 500 } }));
console.log(await requestJson(`${base}/ping`));
try { await requestJson(`${base}/payments`, { method: 'POST', body: { amount: -1 } }); }
catch (e) { console.log(e instanceof HttpError, e.message, e.status, e.body); }
server.close();
