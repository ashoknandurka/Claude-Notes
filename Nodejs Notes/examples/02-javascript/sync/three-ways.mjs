// file: sync/three-ways.mjs
import { readFileSync, readFile } from 'node:fs';
import { readFile as readFileP } from 'node:fs/promises';
const file = new URL('./data.txt', import.meta.url);

console.log('1 sync     :', readFileSync(file, 'utf8').trim());

readFile(file, 'utf8', (err, text) => {
  if (err) throw err;
  console.log('4 callback :', text.trim());
  readFileP(file, 'utf8').then((t) => console.log('5 promise  :', t.trim()));
});
console.log('2 the callback version returned immediately');
console.log('3 end of the file');
