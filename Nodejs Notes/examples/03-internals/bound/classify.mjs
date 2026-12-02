// file: bound/classify.mjs
import { pbkdf2 } from 'node:crypto';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';

async function classify(label, fn) {
  const cpu0 = process.cpuUsage(), elu0 = performance.eventLoopUtilization(), t0 = performance.now();
  await fn();
  const wall = performance.now() - t0;
  const cpu = process.cpuUsage(cpu0);
  const cpuMs = (cpu.user + cpu.system) / 1000;
  const elu = performance.eventLoopUtilization(elu0).utilization;
  console.log(label.padEnd(22), `wall ${Math.round(wall)} ms | CPU ${Math.round(cpuMs)} ms | main thread busy ${Math.round(elu * 100)}%`);
}
await sleep(50);
await classify('I/O-bound (wait)', () => sleep(300));
await classify('CPU on main thread', async () => { await null; let x = 0; for (let i = 0; i < 4e8; i++) x += i; return x; });
await classify('CPU on the pool', () => promisify(pbkdf2)('pw', 'salt', 600_000, 64, 'sha512'));
