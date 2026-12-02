// file: concurrency/layers.mjs
import { pbkdf2 } from 'node:crypto';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { availableParallelism } from 'node:os';
import { WorkerPool } from '../workers/pool.mjs';
const time = async (label, n, fn) => {
  const one = await run(1, fn), many = await run(n, fn);
  console.log(label.padEnd(26), `1 task ${one} ms | ${n} tasks ${many} ms | ${(many / one).toFixed(1)}x`);
};
const run = async (n, fn) => {
  const t = performance.now();
  await Promise.all(Array.from({ length: n }, fn));
  return Math.round(performance.now() - t);
};
const hash = promisify(pbkdf2);
const pool = new WorkerPool(new URL('../workers/task-worker.mjs', import.meta.url), { size: 8 });
await Promise.all(Array.from({ length: 8 }, () => pool.run({ name: 'primes', arg: 1e5 })));
function primes(max) {
  let n = 0;
  outer: for (let i = 2; i <= max; i++) {
    for (let j = 2; j * j <= i; j++) if (i % j === 0) continue outer;
    n++;
  }
  return n;
}
primes(1e5);
await time('waiting (timer, network)', 8, () => sleep(200));
await time('thread pool (4 threads)', 8, () => hash('pw', 'salt', 300_000, 64, 'sha512'));
await time('8 worker threads', 8, () => pool.run({ name: 'primes', arg: 1_500_000 }));
await time('main thread', 8, async () => primes(1_500_000));
await pool.close();
console.log('cores:', availableParallelism());
