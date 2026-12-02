// file: demos/load-shedding.mjs
// Many clients keep sending requests to a server that can handle only a fraction of them.
// Latency is measured separately for accepted (200) and rejected (503) requests; clients give up after 2 s.
import { setTimeout as sleep } from 'node:timers/promises';
import { loud, startServer } from './lib.mjs';

async function hammer(url, { clients = 60, seconds = 6, clientTimeoutMs = 2000 } = {}) {
  const ok = [], rejected = [];
  let timedOut = 0;
  const end = performance.now() + seconds * 1000;
  await Promise.all(Array.from({ length: clients }, async () => {
    while (performance.now() < end) {
      const t = performance.now();
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(clientTimeoutMs) });   // real clients give up too
        await res.arrayBuffer();
        (res.status === 200 ? ok : rejected).push(performance.now() - t);
        if (res.status === 503) await sleep(1000);                     // honour Retry-After: 1
      } catch { timedOut++; }
    }
  }));
  const p = (a, q) => (a.length ? Math.round(a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)]) : '-');
  return { ok: ok.length, okP50: p(ok, 0.5), okP99: p(ok, 0.99), rejected: rejected.length, rejP50: p(rejected, 0.5), timedOut };
}

const scenarios = [
  ['I/O-bound: database saturated', '/orders/recent', { clients: 300 }, { LOAD_SHEDDING: '0' }, { MAX_IN_FLIGHT: '30' }],
];
for (const [title, path, options, without, withShedding] of scenarios) {
  console.log(title);
  for (const [label, env] of [['  without load shedding', without], ['  with load shedding', withShedding]]) {
    const server = await startServer({ ...loud, ...env });
    const r = await hammer(server.url + path, options);
    console.log(`${label.padEnd(24)} answered ${String(r.ok).padStart(5)} (p50 ${String(r.okP50).padStart(4)} ms, p99 ${String(r.okP99).padStart(4)} ms)` +
      `  503: ${String(r.rejected).padStart(4)} (p50 ${String(r.rejP50).padStart(3)} ms)  client timeouts: ${r.timedOut}`);
    await server.stop();
  }
}
