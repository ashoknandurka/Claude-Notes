// file: fs/apis.mjs
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import * as fs from 'node:fs';

const file = import.meta.filename;
console.log('sync    :', readFileSync(file, 'utf8').length);                         // blocks
fs.readFile(file, 'utf8', (err, text) => console.log('callback:', text.length));      // classic
console.log('promise :', (await readFile(file, 'utf8')).length);                     // modern
