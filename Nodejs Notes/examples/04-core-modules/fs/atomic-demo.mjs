// file: fs/atomic-demo.mjs
import { writeFile, readFile, readdir, mkdir, rm } from 'node:fs/promises';
import { writeFileAtomic } from './atomic-write.mjs';
const dir = '/tmp/atomic-demo';
await rm(dir, { recursive: true, force: true });
await mkdir(dir);
const big = JSON.stringify({ items: Array.from({ length: 200_000 }, (_, i) => ({ id: i })) });

for (const [label, write] of [['writeFile      ', writeFile], ['writeFileAtomic', writeFileAtomic]]) {
  const file = `${dir}/catalog.json`;
  await writeFile(file, big);
  let reads = 0, broken = 0, writing = true;
  const reader = (async () => {
    while (writing) {
      reads++;
      try { JSON.parse(await readFile(file, 'utf8')); } catch { broken++; }
    }
  })();
  for (let i = 0; i < 20; i++) await write(file, big);
  writing = false;
  await reader;
  console.log(label, '| reads', reads > 20 ? 'many' : reads, '| saw a broken file', broken > 0);
}
console.log('temp files left:', (await readdir(dir)).filter((f) => f.endsWith('.tmp')).length);
