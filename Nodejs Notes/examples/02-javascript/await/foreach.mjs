// file: await/foreach.mjs
import { setTimeout as sleep } from 'node:timers/promises';
const save = async (id) => { await sleep(5); console.log('saved', id); };
[1, 2].forEach(async (id) => { await save(id); });
console.log('forEach says: all saved');
await sleep(30);
for (const id of [3, 4]) await save(id);
console.log('for...of says: all saved');
