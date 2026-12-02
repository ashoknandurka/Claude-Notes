// file: loop/between.mjs
setTimeout(() => {
  console.log('timer A');
  Promise.resolve().then(() => console.log('  microtask from A'));
}, 1);
setTimeout(() => console.log('timer B'), 1);
