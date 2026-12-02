// file: modules/counter.cjs
console.log('counter.cjs is being evaluated');
let count = 0;
module.exports = { count, increment: () => ++count, read: () => count };
