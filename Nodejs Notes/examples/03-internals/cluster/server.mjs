// file: cluster/server.mjs
import cluster from 'node:cluster';
import http from 'node:http';
import { pbkdf2Sync } from 'node:crypto';
const size = Number(process.argv[2] ?? 4);

if (cluster.isPrimary) {
  let ready = 0, stopping = false;
  for (let i = 0; i < size; i++) cluster.fork({ PORT: 0 });
  cluster.on('listening', (_w, addr) => { if (++ready === size) run(addr.port); });
  cluster.on('exit', (w, code) => {
    if (stopping) return;
    console.log(`worker died (code ${code}), starting another`);
    cluster.fork();
  });
  async function run(port) {
    const url = `http://localhost:${port}`;
    const t = performance.now();
    const pids = await Promise.all(Array.from({ length: 24 }, () =>
      fetch(url, { headers: { connection: 'close' } }).then((r) => r.text())));
    console.log(`${size} process(es): 24 requests in ${Math.round(performance.now() - t)} ms, served by ${new Set(pids).size} pid(s)`);
    if (process.argv[3] === 'crash') {
      const again = new Promise((r) => cluster.on('listening', r));
      await fetch(url + '/crash').catch(() => console.log('client saw a failed request'));
      await again;
      console.log('next request:', (await fetch(url)).status);
    }
    stopping = true;
    for (const w of Object.values(cluster.workers)) w.kill();
  }
} else {
  http.createServer((req, res) => {
    if (req.url === '/crash') process.exit(1);
    pbkdf2Sync('pw', 'salt', 100_000, 64, 'sha512');      // stands for CPU-heavy rendering
    res.end(String(process.pid));
  }).listen(0);
}
