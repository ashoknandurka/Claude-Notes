// file: modules/use-counter.cjs
const a = require('./counter.cjs');
const b = require('./counter.cjs');
a.increment();
console.log('same object:', a === b);
console.log('copied value:', a.count, '| real value:', b.read());
