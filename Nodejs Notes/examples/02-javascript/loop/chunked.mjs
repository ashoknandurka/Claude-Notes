// file: loop/chunked.mjs
import { setImmediate as yieldToLoop } from 'node:timers/promises';
const work = (n) => { let x = 0; for (let i = 0; i < n; i++) x += Math.sqrt(i); return x; };
const N = 400, SIZE = 1_000_000;

async function run(label, shouldYield) {
  let last = performance.now(), worst = 0;
  const tick = setInterval(() => {
    const now = performance.now();
    worst = Math.max(worst, now - last - 10);
    last = now;
  }, 10);
  await new Promise((r) => setTimeout(r, 30));
  const t = performance.now();
  for (let i = 0; i < N; i++) {
    work(SIZE);
    if (shouldYield && i % 10 === 0) await yieldToLoop();
  }
  const total = performance.now() - t;
  await new Promise((r) => setTimeout(r, 30));
  clearInterval(tick);
  console.log(`${label}: total ${Math.round(total)} ms, worst timer delay ${Math.round(worst)} ms`);
}
await run('one block', false);
await run('yielding ', true);
