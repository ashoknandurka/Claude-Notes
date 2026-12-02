// file: os/info.mjs
import os from 'node:os';
const gb = (n) => (n / 2 ** 30).toFixed(1) + ' GB';
console.log({
  platform: os.platform(), arch: os.arch(), release: os.release().split('-')[0],
  cpus: os.cpus().length, availableParallelism: os.availableParallelism(),
  totalmem: gb(os.totalmem()), freemem: gb(os.freemem()),
  // Returns a huge number when there is no container limit
  constrainedMemory: process.constrainedMemory() < os.totalmem() ? gb(process.constrainedMemory()) : 'no limit',
  loadavg: os.loadavg().map((n) => n.toFixed(2)), uptimeHours: Math.round(os.uptime() / 3600) >= 0,
  hostname: typeof os.hostname(), tmpdir: os.tmpdir(), homedir: os.homedir(), eol: JSON.stringify(os.EOL),
});
console.log('interfaces:', Object.keys(os.networkInterfaces()));
