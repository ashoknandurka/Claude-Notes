// file: memory/oom.mjs
const cache = new Map();                       // never evicts
for (let i = 0; ; i++) cache.set(i, { user: i, cart: new Array(50).fill(i) });
