// file: child/spawn-stream.mjs
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const child = spawn(process.execPath, ['-e', 'for (let i = 0; i < 1e5; i++) console.log("line", i)'],
  { stdio: ['ignore', 'pipe', 'inherit'] });
const closed = once(child, 'close');                  // also rejects if the program cannot start
let bytes = 0, chunks = 0;
for await (const chunk of child.stdout) { bytes += chunk.length; chunks++; }
const [code, signal] = await closed;
console.log({ code, signal, bytes, manyChunks: chunks > 5 });

try { await once(spawn('no-such-program'), 'close'); } catch (e) { console.log('spawn failed:', e.code); }
