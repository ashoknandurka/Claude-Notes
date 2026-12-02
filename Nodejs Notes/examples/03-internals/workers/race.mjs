// file: workers/race.mjs
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import { once } from 'node:events';
if (isMainThread) {
  for (const mode of ['plain', 'atomic']) {
    const counter = new Int32Array(new SharedArrayBuffer(4));
    await Promise.all([1, 2].map(() =>
      once(new Worker(new URL(import.meta.url), { workerData: { counter, mode } }), 'exit')));
    console.log(mode.padEnd(6), 'expected 10000000, correct:', counter[0] === 10_000_000);
  }
} else {
  const { counter, mode } = workerData;
  for (let i = 0; i < 5_000_000; i++) {
    if (mode === 'plain') counter[0]++;        // read, add, write: three steps
    else Atomics.add(counter, 0, 1);           // one indivisible step
  }
}
