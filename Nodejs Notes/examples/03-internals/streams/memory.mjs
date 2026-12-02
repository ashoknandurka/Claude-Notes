// file: streams/memory.mjs
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, writeFile, rm, open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const mode = process.argv[2];
const src = path.join(tmpdir(), 'big.bin'), dst = path.join(tmpdir(), 'copy.bin');
const f = await open(src, 'w'); await f.truncate(400 * 2 ** 20); await f.close();

if (mode === 'readFile') await writeFile(dst, await readFile(src));
else await pipeline(createReadStream(src), createWriteStream(dst));
console.log(mode.padEnd(9), 'peak memory', Math.round(process.resourceUsage().maxRSS / 1024), 'MB');
await Promise.all([rm(src), rm(dst)]);
