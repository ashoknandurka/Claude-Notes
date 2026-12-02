// file: zlib/bomb.mjs
import { gzipSync, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
const bomb = gzipSync(Buffer.alloc(200 * 2 ** 20));            // 200 MB of zeros
console.log('compressed size:', Math.round(bomb.length / 1024), 'KB');

const gunzipAsync = promisify(gunzip);
try { await gunzipAsync(bomb, { maxOutputLength: 10 * 2 ** 20 }); }
catch (e) { console.log('with maxOutputLength:', e.code); }
const out = await gunzipAsync(bomb);
console.log('without a limit:', Math.round(out.length / 2 ** 20), 'MB in memory');
