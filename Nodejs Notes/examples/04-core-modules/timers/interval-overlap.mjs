// file: timers/interval-overlap.mjs
import { setTimeout as sleep } from 'node:timers/promises';
let running = 0, maxRunning = 0;
const job = async () => { running++; maxRunning = Math.max(maxRunning, running); await sleep(50); running--; };

const handle = setInterval(job, 10);                         // does not wait for the job
await sleep(200); clearInterval(handle); await sleep(60);
console.log('setInterval: max jobs at once =', maxRunning);

maxRunning = 0;
const ac = new AbortController();
setTimeout(() => ac.abort(), 200);
(async () => {
  while (!ac.signal.aborted) { await job(); await sleep(10, null, { signal: ac.signal }).catch(() => {}); }
})();
await sleep(260);
console.log('loop with sleep: max jobs at once =', maxRunning);
