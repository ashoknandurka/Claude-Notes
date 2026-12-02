// file: als/request-context.mjs
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const context = new AsyncLocalStorage();

// Any function, however deep, can log with the current request id. No parameters needed.
const log = (msg) => console.log(`[${context.getStore()?.requestId ?? 'no-request'}] ${msg}`);

async function findProduct(id) {
  await sleep(Math.random() * 20);                  // database work, with other requests in between
  log(`loaded product ${id}`);
}

const server = http.createServer((req, res) => {
  const requestId = req.headers['x-request-id'] ?? randomUUID().slice(0, 8);
  context.run({ requestId }, async () => {
    log(`start ${req.url}`);
    await findProduct(req.url.slice(1));
    res.end('ok');
    log('done');
  });
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}`;
await Promise.all(['A', 'B', 'C'].map((id) => fetch(`${url}/${id}`, { headers: { 'x-request-id': `req-${id}` } })));
log('outside any request');
server.close();
