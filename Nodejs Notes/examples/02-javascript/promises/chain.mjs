// file: promises/chain.mjs
Promise.resolve(1)
  .then((n) => n + 1)                          // a value: passed on
  .then((n) => Promise.resolve(n * 10))        // a promise: waited for
  .then((n) => { n + 1; })                     // forgot to return
  .then((n) => { console.log('value:', n); throw new Error('boom'); })
  .then(() => console.log('skipped'))
  .catch((e) => { console.log('caught:', e.message); return 'recovered'; })
  .finally(() => 'ignored return value')
  .then((v) => console.log('after catch:', v));
