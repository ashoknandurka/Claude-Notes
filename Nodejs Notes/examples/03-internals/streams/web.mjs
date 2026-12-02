// file: streams/web.mjs
import { Readable } from 'node:stream';
const web = new Blob(['hello web streams']).stream();     // also what fetch() gives as body
console.log(web.constructor.name);
for await (const chunk of Readable.fromWeb(web)) console.log(chunk.toString());
console.log(Readable.toWeb(Readable.from(['x'])).constructor.name);
