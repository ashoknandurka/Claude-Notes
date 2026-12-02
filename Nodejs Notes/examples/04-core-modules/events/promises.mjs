// file: events/promises.mjs
import { EventEmitter, once, on } from 'node:events';
const job = new EventEmitter();

setTimeout(() => job.emit('progress', 50), 5);
setTimeout(() => job.emit('progress', 100), 10);
setTimeout(() => job.emit('done', 'report.pdf'), 15);

const [file] = await once(job, 'done');                     // rejects if 'error' is emitted
console.log('once:', file);

// AbortSignal.timeout does not keep the process alive by itself (its timer is unref'd).
const keepAlive = setTimeout(() => {}, 1000);
await once(job, 'done', { signal: AbortSignal.timeout(20) }).catch((e) => console.log('once timed out:', e.name));
clearTimeout(keepAlive);

const ac = new AbortController();
setTimeout(() => { job.emit('progress', 1); job.emit('progress', 2); }, 5);
setTimeout(() => ac.abort(), 20);
try {
  for await (const [pct] of on(job, 'progress', { signal: ac.signal })) console.log('on:', pct);
} catch (e) { console.log('loop ended by', e.name); }

console.log('listeners left after the loop:', job.listenerCount('progress'));
