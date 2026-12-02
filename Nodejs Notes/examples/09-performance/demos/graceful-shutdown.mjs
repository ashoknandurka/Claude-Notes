// file: demos/graceful-shutdown.mjs
// A request is in progress when the platform sends SIGTERM.
import { setTimeout as sleep } from 'node:timers/promises';
import { loud, startServer } from './lib.mjs';
import { spawn } from 'node:child_process';

const server = await startServer({ ...loud, READINESS_DELAY_MS: '100' });
const t0 = performance.now();
const at = () => `${String(Math.round((performance.now() - t0) / 10) * 10).padStart(4)} ms`;
server.child.stdout.on('data', (d) => d.toString().trim().split('\n').forEach((l) => {
  const { msg } = JSON.parse(l); if (msg.startsWith('shutdown')) console.log(`${at()}  server: ${msg}`);
}));
const inFlight = fetch(`${server.url}/slow-io`).then((r) => console.log(`${at()}  in-flight request finished: ${r.status}`));
await sleep(20);
server.child.kill('SIGTERM');
console.log(`${at()}  SIGTERM sent (a 200 ms request is in progress)`);
await sleep(40);
const ready = await fetch(`${server.url}/health/ready`);
console.log(`${at()}  readiness during shutdown: ${ready.status} ${JSON.stringify(await ready.json())}`);
await inFlight;
await sleep(200);
await fetch(`${server.url}/products/1`).then((r) => console.log(`${at()}  new request: ${r.status}`), (e) => console.log(`${at()}  new request: ${e.cause?.code}`));
const code = await new Promise((r) => (server.child.exitCode !== null ? r(server.child.exitCode) : server.child.once('exit', r)));
console.log(`${at()}  exit code ${code}`);
