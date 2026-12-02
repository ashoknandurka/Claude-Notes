// file: backpressure/defaults.mjs
import { createReadStream } from 'node:fs';
import { getDefaultHighWaterMark } from 'node:stream';
console.log('byte streams  :', getDefaultHighWaterMark(false));
console.log('object streams:', getDefaultHighWaterMark(true));
console.log('fs read stream:', createReadStream(import.meta.filename).readableHighWaterMark);
console.log('process.stdout:', process.stdout.writableHighWaterMark);
