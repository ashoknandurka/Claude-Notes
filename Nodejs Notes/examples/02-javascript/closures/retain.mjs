// file: closures/retain.mjs      run: node --expose-gc closures/retain.mjs
const mb = () => { globalThis.gc(); return Math.round(process.memoryUsage().heapUsed / 2 ** 20); };
const makeReport = () => Array.from({ length: 200_000 }, (_, i) => ({ id: i, total: i * 2 }));

function leaky() {
  const report = makeReport();
  return () => report.length;                  // keeps all 200k rows
}
function lean() {
  const report = makeReport();
  const count = report.length;
  return () => count;                          // keeps one number
}
console.log('baseline', mb(), 'MB');
let f = leaky();
console.log('leaky   ', mb(), 'MB', f());
f = lean();
console.log('lean    ', mb(), 'MB', f());
