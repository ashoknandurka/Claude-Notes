// file: snippets/event-loop.cjs   Run order inside an I/O callback (CommonJS, so the start is not inside a module evaluation).
const fs = require('node:fs');

fs.readFile(__filename, () => {
  setTimeout(() => console.log('5 setTimeout 0'), 0);
  setImmediate(() => console.log('4 setImmediate'));
  Promise.resolve().then(() => console.log('3 promise'));
  process.nextTick(() => console.log('2 nextTick'));
  console.log('1 sync');
});
