// file: workers/task-worker.mjs
import { parentPort } from 'node:worker_threads';
const tasks = {
  primes(max) {
    let n = 0;
    outer: for (let i = 2; i <= max; i++) {
      for (let j = 2; j * j <= i; j++) if (i % j === 0) continue outer;
      n++;
    }
    return n;
  },
  failSilently() { throw new Error(''); },
  fail() { throw new Error('task failed'); },
  crash() { process.exit(7); },
  uncaught() { setTimeout(() => { throw new Error('escaped'); }, 1); return new Promise(() => {}); },
};
parentPort.on('message', async ({ name, arg }) => {
  try { parentPort.postMessage({ result: await tasks[name](arg) }); }
  catch (e) { parentPort.postMessage({ error: e.message }); }
});
parentPort.postMessage('ready');
