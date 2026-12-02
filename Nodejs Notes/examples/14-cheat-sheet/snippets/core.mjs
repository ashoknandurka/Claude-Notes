// file: snippets/core.mjs   The core-module calls used most often.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { parseArgs, styleText, inspect } from 'node:util';
import { AsyncLocalStorage } from 'node:async_hooks';

// Paths: this file's folder, without __dirname.
console.log('dirname    ', path.basename(import.meta.dirname), path.basename(import.meta.filename));

// Files: promises API; a temp folder that is always removed.
const dir = await mkdtemp(path.join(tmpdir(), 'cheat-'));
try {
  const file = path.join(dir, 'orders.json');
  await writeFile(file, JSON.stringify({ orders: 3 }));
  console.log('readFile   ', JSON.parse(await readFile(file, 'utf8')));
  // Streams: pipeline handles backpressure and errors, and closes everything.
  await pipeline(createReadStream(file), createGzip(), createWriteStream(`${file}.gz`));
  console.log('gzip bytes ', (await readFile(`${file}.gz`)).length > 0);
} finally {
  await rm(dir, { recursive: true, force: true });
}

// Crypto: ids, tokens, hashes, constant-time comparison.
console.log('uuid       ', randomUUID().length, '| token', randomBytes(32).toString('base64url').length, 'chars');
console.log('sha256     ', createHash('sha256').update('hello').digest('hex').slice(0, 16));
const a = Buffer.from('secret-a'), b = Buffer.from('secret-a');
console.log('timingSafe ', a.length === b.length && timingSafeEqual(a, b));

// CLI arguments without a library.
const { values, positionals } = parseArgs({
  args: ['--port', '8080', '--verbose', 'serve'], allowPositionals: true,
  options: { port: { type: 'string', short: 'p' }, verbose: { type: 'boolean' } },
});
console.log('parseArgs  ', values, positionals);

// Request context without passing it through every call.
const als = new AsyncLocalStorage();
await als.run({ requestId: 'r-1' }, async () => {
  await new Promise((r) => setTimeout(r, 1));
  console.log('ALS        ', als.getStore());
});

console.log('inspect    ', inspect({ a: { b: { c: { d: 1 } } } }, { depth: 0 }));
// styleText skips the colour codes when stdout is not a terminal (piped, in CI, in a container log).
console.log('styleText  ', JSON.stringify(styleText('green', 'ok')), JSON.stringify(styleText('green', 'ok', { validateStream: false })));
