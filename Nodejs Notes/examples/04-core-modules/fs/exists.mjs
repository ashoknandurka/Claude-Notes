// file: fs/exists.mjs
import { readFile } from 'node:fs/promises';

// Do not check first and read later: the file can change in between.
// Read, and handle the error you expect.
export async function readJsonIfExists(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;    // expected: use the default
    throw err;                                     // anything else is a real problem
  }
}
if (import.meta.main) {
  console.log(await readJsonIfExists('/tmp/missing.json', { theme: 'light' }));
  await readJsonIfExists('/etc/hostname', {}).catch((e) => console.log('not JSON:', e.name));
}
