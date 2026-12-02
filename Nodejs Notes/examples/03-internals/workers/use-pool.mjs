// file: workers/use-pool.mjs
import { availableParallelism } from 'node:os';
import { WorkerPool } from './pool.mjs';
console.log('cores available:', availableParallelism());
for (const size of [1, 2, 4, 8]) {
  const pool = new WorkerPool(new URL('./task-worker.mjs', import.meta.url), { size });
  await Promise.all(Array.from({ length: size }, () => pool.run({ name: 'primes', arg: 1000 })));
  const t = performance.now();
  await Promise.all(Array.from({ length: 16 }, () => pool.run({ name: 'primes', arg: 1_500_000 })));
  console.log(`${size} worker(s): 16 tasks in ${Math.round(performance.now() - t)} ms`);
  await pool.close();
}
