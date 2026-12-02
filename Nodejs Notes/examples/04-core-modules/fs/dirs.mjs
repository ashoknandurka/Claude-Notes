// file: fs/dirs.mjs
import { mkdir, writeFile, readdir, stat, cp, rm, glob } from 'node:fs/promises';
const root = '/tmp/uploads-demo';
await rm(root, { recursive: true, force: true });
await mkdir(`${root}/2026/12/invoices`, { recursive: true });     // no error if it exists
await writeFile(`${root}/2026/12/invoices/inv-1.pdf`, 'pdf');
await writeFile(`${root}/2026/12/photo.jpg`, 'jpg');

const entries = await readdir(root, { recursive: true, withFileTypes: true });
console.log(entries.filter((e) => e.isFile()).map((e) => e.name));

const pdfs = await Array.fromAsync(glob('**/*.pdf', { cwd: root }));
console.log('glob:', pdfs);

const s = await stat(`${root}/2026/12/photo.jpg`);
console.log({ size: s.size, isFile: s.isFile(), modified: s.mtime instanceof Date });

await cp(`${root}/2026`, `${root}-backup`, { recursive: true });
await rm(root, { recursive: true, force: true });
console.log('copy exists:', (await stat(`${root}-backup/12/photo.jpg`)).isFile());
await rm(`${root}-backup`, { recursive: true });
