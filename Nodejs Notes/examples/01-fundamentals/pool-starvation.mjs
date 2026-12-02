// file: pool-starvation.mjs
import { pbkdf2 } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const start = performance.now();
const ms = () => `${Math.round(performance.now() - start)} ms`;

const hashes = Number(process.argv[2]);
for (let i = 0; i < hashes; i++) pbkdf2('secret', 'salt', 600_000, 64, 'sha512', () => {});

await readFile(new URL('./layers.mjs', import.meta.url));
console.log(`with ${hashes} hashes running, a tiny file read took ${ms()}`);
process.exit(0);
