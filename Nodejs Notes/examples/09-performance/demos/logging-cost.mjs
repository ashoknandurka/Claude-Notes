// file: demos/logging-cost.mjs
// Writing 200,000 log lines to a pipe. Both variants write the same fields, so the output sizes match.
import { spawnSync } from 'node:child_process';

const variants = {
  'console.log(JSON.stringify(...))': `const os = require('os'); const hostname = os.hostname();
    for (let i = 0; i < 2e5; i++) console.log(JSON.stringify({ level: 30, time: Date.now(), pid: process.pid, hostname, orderId: i, total: 4999, msg: 'order placed' }));`,
  'pino (synchronous, default)': `const log = require('pino')();
    for (let i = 0; i < 2e5; i++) log.info({ orderId: i, total: 4999 }, 'order placed');`,
  'pino (async destination)': `const pino = require('pino'); const dest = pino.destination({ sync: false }); const log = pino(dest);
    for (let i = 0; i < 2e5; i++) log.info({ orderId: i, total: 4999 }, 'order placed'); dest.flushSync();`,
  'pino, level warn (info skipped)': `const log = require('pino')({ level: 'warn' });
    for (let i = 0; i < 2e5; i++) log.info({ orderId: i, total: 4999 }, 'order placed');`,
};
for (const [label, code] of Object.entries(variants)) {
  const t = performance.now();
  const r = spawnSync(process.execPath, ['-e', code], { cwd: process.cwd(), maxBuffer: 1 << 30 });
  console.log(label.padEnd(34), `${String(Math.round(performance.now() - t)).padStart(5)} ms, ${(r.stdout.length / 2 ** 20).toFixed(1)} MB written`);
}
