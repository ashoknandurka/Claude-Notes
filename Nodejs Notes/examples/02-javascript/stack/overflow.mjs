// file: stack/overflow.mjs
let depth = 0;
const recurse = () => { depth++; recurse(); };
try { recurse(); } catch (e) { console.log(e.name + ':', e.message, '| depth over 5000:', depth > 5000); }

// The same walk without using the call stack.
let node = null;
for (let i = 0; i < 1_000_000; i++) node = { next: node };
let count = 0;
for (let n = node; n; n = n.next) count++;
console.log('loop walked', count, 'levels');
