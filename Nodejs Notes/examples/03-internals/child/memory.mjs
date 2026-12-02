// file: child/memory.mjs
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
const mb = (n) => Math.round(n / 2 ** 20);

let t = performance.now();
const child = spawn(process.execPath, ['-e', 'process.send(process.memoryUsage().rss)'],
  { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
const [rss] = await once(child, 'message');
console.log('child process: ready in', Math.round(performance.now() - t), 'ms, rss', mb(rss), 'MB');

const before = process.memoryUsage().rss;
t = performance.now();
const code = 'require("node:worker_threads").parentPort.postMessage(1); setInterval(() => {}, 1000)';
const worker = new Worker(code, { eval: true });
await once(worker, 'message');
console.log('worker thread: ready in', Math.round(performance.now() - t), 'ms, rss grew', mb(process.memoryUsage().rss - before), 'MB');
await worker.terminate();
