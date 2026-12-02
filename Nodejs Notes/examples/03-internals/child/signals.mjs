// file: child/signals.mjs
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const code = `process.on('SIGTERM', () => { console.log('  cleaning up'); process.exit(0); });
setInterval(() => {}, 1000); console.log('  ready');`;
for (const signal of ['SIGTERM', 'SIGKILL']) {
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const out = [];
  child.stdout.on('data', (d) => out.push(d));
  await once(child.stdout, 'data');
  child.kill(signal);
  const [exit, sig] = await once(child, 'close');
  console.log(signal, '-> exit', exit, 'signal', sig);
  console.log(Buffer.concat(out).toString().trimEnd());
}
