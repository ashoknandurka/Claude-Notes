// file: backpressure/ignore.mjs
import { Writable } from 'node:stream';
import { once } from 'node:events';
const mode = process.argv[2];
const slow = new Writable({                              // a slow disk or client
  highWaterMark: 256 * 1024,
  write(_chunk, _enc, cb) { setTimeout(cb, 1); },
});
let falseCount = 0, peak = 0;
for (let i = 0; i < 2000; i++) {
  const ok = slow.write(Buffer.alloc(64 * 1024, 1));
  peak = Math.max(peak, slow.writableLength);
  if (!ok) { falseCount++; if (mode === 'respect') await once(slow, 'drain'); }
}
slow.end();
await once(slow, 'finish');
console.log(mode.padEnd(8), '| write() returned false', falseCount, 'times | peak queued',
  (peak / 2 ** 20).toFixed(2), 'MB | peak RSS', Math.round(process.resourceUsage().maxRSS / 1024), 'MB');
