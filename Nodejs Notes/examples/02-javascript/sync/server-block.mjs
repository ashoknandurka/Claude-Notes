// file: sync/server-block.mjs
import { pbkdf2, pbkdf2Sync } from 'node:crypto';
import http from 'node:http';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';

const ITER = 600_000;
if (!isMainThread) {
  // The server gets its own thread, so that the client's clock is not blocked too.
  const server = http.createServer((req, res) => {
    if (req.url === '/sync') {
      pbkdf2Sync('pw', 'salt', ITER, 64, 'sha512');
      return res.end('done');
    }
    if (req.url === '/async') {
      return pbkdf2('pw', 'salt', ITER, 64, 'sha512', () => res.end('done'));
    }
    res.end('pong');
  });
  server.listen(0, () => parentPort.postMessage(server.address().port));
} else {
  const worker = new Worker(new URL(import.meta.url));
  const port = await new Promise((resolve) => worker.once('message', resolve));
  const get = (path) => fetch(`http://localhost:${port}${path}`).then((r) => r.text());
  await Promise.all([get('/ping'), get('/ping')]);      // warm up two connections

  for (const kind of ['/sync', '/async']) {
    const heavy = get(kind);
    await new Promise((r) => setTimeout(r, 20));         // let it start
    const t = performance.now();
    await get('/ping');
    console.log(`/ping while ${kind.padEnd(6)} runs: ${Math.round(performance.now() - t)} ms`);
    await heavy;
  }
  await worker.terminate();
}
