// file: modules/interop.mjs
import { read } from './named.cjs';          // detected by static analysis
import counter from './counter.cjs';         // default import = module.exports
console.log('named import:', read());
console.log('default import:', Object.keys(counter));

const ns = await import('./counter.cjs');
console.log('names detected in counter.cjs:', Object.keys(ns));
