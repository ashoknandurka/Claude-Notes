// file: child/exec-file.mjs
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);
const { stdout } = await run(process.execPath, ['-p', '1 + 1']);
console.log('output:', stdout.trim());

await run(process.execPath, ['-e', 'console.error("bad input"); process.exit(3)'])
  .catch((e) => console.log('exit code', e.code, '| stderr', e.stderr.trim()));
await run(process.execPath, ['-e', 'setTimeout(()=>{}, 60000)'], { timeout: 200 })
  .catch((e) => console.log('timeout: killed', e.killed, '| signal', e.signal));
await run(process.execPath, ['-e', 'console.log("x".repeat(2e6))'])
  .catch((e) => console.log('too much output:', e.code));
