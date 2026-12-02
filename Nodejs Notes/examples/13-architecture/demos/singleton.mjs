// file: demos/singleton.mjs
// When is a module-level singleton really single?
import { createRequire } from 'node:module';
import * as esmCounter from 'dual-counter';
import * as again from 'dual-counter';
import { registry } from './singleton/registry.js';

const require = createRequire(import.meta.url);

console.log('1. Same specifier imported twice');
console.log('   same object:', esmCounter === again, '| next():', esmCounter.next(), again.next());

console.log('2. The same package through require() (the CommonJS build)');
const cjsCounter = require('dual-counter');
console.log(`   builds: ${esmCounter.build} and ${cjsCounter.build} | esm next(): ${esmCounter.next()} | cjs next(): ${cjsCounter.next()}`);

console.log('3. The same file with a different URL');
const copy = await import('./singleton/registry.js?copy');
registry.set('cart', 3);
console.log('   original sees cart:', registry.get('cart'), '| copy sees cart:', copy.registry.get('cart'));

console.log('4. Hidden shared state between two "tests" in one process');
function testA() { registry.set('user', 'alice'); return registry.size; }
function testB() { return registry.has('user') ? `fails: sees ${registry.get('user')} from testA` : 'passes'; }
console.log('   testA leaves', testA(), 'entries | testB', testB());
