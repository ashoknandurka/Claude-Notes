// file: pool/who-runs.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
const threads = () => readdirSync('/proc/self/task').length;
console.log('threads at start         :', threads());
await readFile(import.meta.filename);
console.log('after the first fs call  :', threads());
const names = readdirSync('/proc/self/task').map((t) => readFileSync(`/proc/self/task/${t}/comm`, 'utf8').trim());
console.log(Object.entries(Object.groupBy(names, (n) => n)).map(([n, l]) => `${n} x${l.length}`).join(', '));
