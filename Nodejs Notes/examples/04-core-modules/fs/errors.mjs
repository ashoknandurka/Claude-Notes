// file: fs/errors.mjs
import { readFile, mkdir, open } from 'node:fs/promises';
for (const [label, run] of [
  ['missing file', () => readFile('/nope/settings.json')],
  ['directory   ', () => readFile('/tmp')],
  ['no access   ', () => readFile('/etc/shadow')],         // run as a normal user, not root
  ['exists      ', () => mkdir('/tmp')],
  ['exclusive   ', () => open('/etc/hostname', 'wx')],
]) {
  try { await run(); } catch (e) { console.log(label, '|', e.code, '|', e.syscall, '|', e.message); }
}
