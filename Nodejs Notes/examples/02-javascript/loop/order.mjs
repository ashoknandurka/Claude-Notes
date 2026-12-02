// file: loop/order.mjs
import { readFile } from 'node:fs';
readFile(import.meta.filename, () => {         // start inside an I/O callback
  console.log('1 sync');
  setTimeout(() => console.log('7 timeout'), 0);
  setImmediate(() => console.log('6 immediate'));
  Promise.resolve()
    .then(() => console.log('4 promise'))
    .then(() => console.log('5 promise, chained'));
  process.nextTick(() => console.log('3 nextTick'));
  console.log('2 sync end');
});
