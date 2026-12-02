// file: closures/shared-context.mjs      run: node --expose-gc closures/shared-context.mjs
const mb = () => { globalThis.gc(); return Math.round(process.memoryUsage().heapUsed / 2 ** 20); };
const rows = () => Array.from({ length: 200_000 }, (_, i) => ({ id: i, total: i * 2 }));

function separate() {
  const big = rows(); const name = 'report';
  void big.length;
  return () => name;
}
function shared() {
  const big = rows(); const name = 'report';
  const count = () => big.length;              // another closure captures big
  count();
  return () => name;                           // this one does not mention big
}
console.log('baseline      ', mb(), 'MB');
let f = separate();
console.log('no sibling    ', mb(), 'MB', f());
f = shared();
console.log('sibling closure', mb(), 'MB', f());
