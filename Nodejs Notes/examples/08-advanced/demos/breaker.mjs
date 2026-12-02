// file: demos/breaker.mjs
// A dependency that hangs. Each call has a 300 ms timeout. 20 requests, one after another.
import http from 'node:http';
import { createCircuitBreaker } from '../src/resilience/circuit-breaker.js';

const hanging = http.createServer(() => { /* never answers */ });
await new Promise((r) => hanging.listen(0, r));
const url = `http://localhost:${hanging.address().port}/stock`;
const callStock = () => fetch(url, { signal: AbortSignal.timeout(300) });

async function run(label, call) {
  const t = performance.now();
  const outcomes = {};
  for (let i = 0; i < 20; i++) {
    const r = await call().then(() => 'ok', (e) => e.name);
    outcomes[r] = (outcomes[r] ?? 0) + 1;
  }
  console.log(label.padEnd(16), `${Math.round(performance.now() - t)} ms total`, JSON.stringify(outcomes));
}
await run('no breaker', callStock);
const breaker = createCircuitBreaker({ name: 'stock', minimumCalls: 5, failureThreshold: 0.5, openMs: 10_000,
  onStateChange: ({ from, to }) => console.log(`  breaker: ${from} -> ${to}`) });
await run('with breaker', () => breaker.call(callStock));
hanging.closeAllConnections(); hanging.close();
