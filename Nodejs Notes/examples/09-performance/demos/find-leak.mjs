// file: demos/find-leak.mjs
// The server is started with LEAK=1. Snapshots are taken on a signal, before and after load.
import { readdir, rm, mkdir } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { load, loud, startServer } from './lib.mjs';
import { diff } from './heap-diff.mjs';

const dir = '/tmp/snapshots';
await rm(dir, { recursive: true, force: true });

for (const leak of ['0', '1']) {
  await mkdir(`${dir}/${leak}`, { recursive: true });                  // Node does not create it
  const server = await startServer({ ...loud, LEAK: leak, LOAD_SHEDDING: '0' },
    ['--heapsnapshot-signal=SIGUSR2', `--diagnostic-dir=${dir}/${leak}`]);
  const memory = async () => (await (await fetch(`${server.url}/metrics`)).text()).match(/^nodejs_heap_size_used_bytes (\S+)/m)[1] / 2 ** 20;
  await load(server.url, { path: '/products/search?q=mouse', connections: 10, duration: 2 });   // warm up
  const before = await memory();
  server.child.kill('SIGUSR2'); await sleep(3000);                    // snapshot 1 (writing it pauses the process)
  for (let round = 1; round <= 3; round++) {
    await load(server.url, { path: '/products/search?q=mouse', connections: 10, duration: 3 });
    console.log(`LEAK=${leak} after load round ${round}: heap used ${(await memory()).toFixed(0)} MB (started at ${before.toFixed(0)} MB)`);
  }
  server.child.kill('SIGUSR2'); await sleep(4000);                    // snapshot 2
  await server.stop();
  if (leak === '1') {
    const files = (await readdir(`${dir}/1`)).filter((f) => f.endsWith('.heapsnapshot')).sort();
    console.log('objects that grew between the snapshots:');
    console.table(await diff(`${dir}/1/${files[0]}`, `${dir}/1/${files[1]}`));
  }
}
