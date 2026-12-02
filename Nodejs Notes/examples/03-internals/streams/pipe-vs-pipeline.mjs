// file: streams/pipe-vs-pipeline.mjs
import { PassThrough, Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
const source = () => Readable.from((function* () { for (;;) yield 'row\n'; })());
const failing = () => new Transform({ transform(_c, _e, cb) { cb(new Error('bad row')); } });
const tick = () => new Promise((r) => setTimeout(r, 20));

const s1 = source(), t1 = failing(), d1 = new PassThrough();
t1.on('error', () => {});
s1.pipe(t1).pipe(d1);
await tick();
console.log('pipe()    : source destroyed', s1.destroyed, '| destination destroyed', d1.destroyed);

const s2 = source(), d2 = new PassThrough();
await pipeline(s2, failing(), d2).catch((e) => console.log('pipeline(): rejected with', e.message));
console.log('pipeline(): source destroyed', s2.destroyed, '| destination destroyed', d2.destroyed);
