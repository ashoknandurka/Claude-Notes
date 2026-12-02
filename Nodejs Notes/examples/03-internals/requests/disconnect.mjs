// file: requests/disconnect.mjs
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
const server = http.createServer(async (_req, res) => {
  const gone = new AbortController();
  res.on('close', () => { if (!res.writableFinished) gone.abort(); });
  try {
    for (let step = 1; step <= 5; step++) {
      await sleep(40, undefined, { signal: gone.signal });
      console.log('report step', step);
    }
    res.end('report');
  } catch (e) { console.log('stopped:', e.name); }
});
await new Promise((r) => server.listen(0, r));
await fetch(`http://localhost:${server.address().port}`, { signal: AbortSignal.timeout(100) })
  .catch((e) => console.log('client:', e.name));
await sleep(100);
server.close();
