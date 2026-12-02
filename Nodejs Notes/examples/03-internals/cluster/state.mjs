// file: cluster/state.mjs
import cluster from 'node:cluster';
import http from 'node:http';
if (cluster.isPrimary) {
  let ready = 0;
  for (let i = 0; i < 4; i++) cluster.fork();
  cluster.on('listening', async (_w, { port }) => {
    if (++ready < 4) return;
    const seen = [];
    for (let i = 0; i < 8; i++) {
      seen.push(await (await fetch(`http://localhost:${port}`, { headers: { connection: 'close' } })).text());
    }
    console.log('counter values returned:', seen.join(' '));
    process.exit(0);
  });
} else {
  let hits = 0;                                          // one per process
  http.createServer((_q, res) => res.end(String(++hits))).listen(0);
}
