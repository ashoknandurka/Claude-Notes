// file: closures/stale.mjs
function createService() {
  let config = { currency: 'INR' };
  const snapshot = config.currency;            // copied once
  return {
    stale: () => snapshot,
    fresh: () => config.currency,              // read at call time
    reload: (next) => { config = next; },
  };
}
const s = createService();
s.reload({ currency: 'USD' });
console.log(s.stale(), s.fresh());
