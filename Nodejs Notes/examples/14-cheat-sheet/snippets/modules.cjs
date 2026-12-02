// file: snippets/modules.cjs   CommonJS loading an ES module (require(esm), no flag on Node 24 and 26).
const lib = require('./esm-lib.mjs');
console.log('require(esm)', lib.greet('cjs'), '| default:', lib.default);
console.log('__dirname   ', require('node:path').basename(__dirname));
