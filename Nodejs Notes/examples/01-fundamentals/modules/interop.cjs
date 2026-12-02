// file: modules/interop.cjs
const live = require('./live.mjs');         // require() of an ES module
console.log('named export through require:', typeof live.increment);
try {
  require('./with-tla.mjs');
} catch (e) {
  console.log(e.code);
}
import('./with-tla.mjs').then((m) => console.log('import() works:', m.settings));
