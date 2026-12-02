// file: demos/lib.mjs
// Helpers for the demos: start the server as a separate process, and load-test it with autocannon.
import { spawn } from 'node:child_process';
import autocannon from 'autocannon';

export async function startServer(env = {}, nodeArgs = []) {
  const child = spawn(process.execPath, [...nodeArgs, 'src/server.js'], {
    env: { ...process.env, PORT: '0', LOG_LEVEL: 'warn', READINESS_DELAY_MS: '0', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const port = await new Promise((resolve, reject) => {
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      const m = /"port":(\d+)/.exec(buf);
      if (m) resolve(Number(m[1]));
    });
    child.once('exit', (code) => reject(new Error(`server exited with ${code}`)));
  });
  return {
    url: `http://localhost:${port}`, child,
    stop: () => new Promise((r) => { child.once('exit', r); child.kill('SIGTERM'); }),
  };
}
// The server must print its port: temporarily raise the log level for the "listening" line.
export const loud = { LOG_LEVEL: 'info' };

export async function load(url, { connections = 50, duration = 5, path = '/', method = 'GET' } = {}) {
  const result = await autocannon({ url: url + path, connections, duration, method });
  const non2xx = result.non2xx + result.errors + result.timeouts;
  return {
    rps: Math.round(result.requests.average),
    p50: result.latency.p50, p99: result.latency.p99, max: result.latency.max,
    ok: result['2xx'], failed: non2xx, s503: result.statusCodeStats?.['503']?.count ?? 0,
  };
}
export const row = (label, r) =>
  `${label.padEnd(34)} ${String(r.rps).padStart(6)} req/s   p50 ${String(r.p50).padStart(5)} ms   p99 ${String(r.p99).padStart(5)} ms` +
  (r.failed ? `   rejected ${r.failed}` : '');
