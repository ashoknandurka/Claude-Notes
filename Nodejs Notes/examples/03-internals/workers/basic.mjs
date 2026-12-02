// file: workers/basic.mjs
import { Worker, isMainThread, parentPort, workerData, threadId } from 'node:worker_threads';
import { once } from 'node:events';

function countPrimes(max) {
  let n = 0;
  outer: for (let i = 2; i <= max; i++) {
    for (let j = 2; j * j <= i; j++) if (i % j === 0) continue outer;
    n++;
  }
  return n;
}
if (isMainThread) {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  countPrimes(8_000_000);
  console.log('on the main thread : timer ticks while computing =', ticks);

  const worker = new Worker(new URL(import.meta.url), { workerData: { max: 8_000_000 } });
  const [msg] = await once(worker, 'message');
  clearInterval(timer);
  console.log('in a worker        : ticks kept going =', ticks > 20, '| primes', msg.primes, '| thread', msg.threadId);
} else {
  parentPort.postMessage({ primes: countPrimes(workerData.max), threadId });
}
