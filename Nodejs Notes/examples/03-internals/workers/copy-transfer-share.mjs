// file: workers/copy-transfer-share.mjs
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
const echo = new Worker(`const { parentPort } = require('node:worker_threads');
parentPort.on('message', (m) => { if (m.shared) Atomics.add(new Int32Array(m.shared), 0, 1);
  parentPort.postMessage('got it'); });`, { eval: true });
const send = async (msg, transfer) => {
  const t = performance.now();
  echo.postMessage(msg, transfer);
  const ms = performance.now() - t;
  await once(echo, 'message');
  return ms.toFixed(1) + ' ms';
};
await send('warm up');
const a = new ArrayBuffer(200 * 2 ** 20);
console.log('copy 200 MB    : postMessage took', await send(a), '| still usable:', a.byteLength > 0);
console.log('transfer 200 MB: postMessage took', await send(a, [a]), '| still usable:', a.byteLength > 0);

const shared = new SharedArrayBuffer(4);
await send({ shared }); await send({ shared });
console.log('shared counter :', Atomics.load(new Int32Array(shared), 0));
await echo.terminate();
