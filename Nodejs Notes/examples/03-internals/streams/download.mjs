// file: streams/download.mjs
import http from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip, gunzipSync } from 'node:zlib';
let closed = false;
async function* rows() {
  try {
    yield 'id,total\n';
    for (let id = 1; id <= 200_000; id++) yield `${id},${id * 10}\n`;
  } finally { closed = true; }                           // release the database cursor here
}
const server = http.createServer(async (_req, res) => {
  res.writeHead(200, { 'content-type': 'text/csv', 'content-encoding': 'gzip' });
  try { await pipeline(Readable.from(rows()), createGzip(), res); }
  catch (e) { console.log('server:', e.code); }
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}`;

const text = await (await fetch(url)).text();
console.log('complete download:', text.split('\n').length - 2, 'rows, cursor released', closed);

closed = false;
http.get(url, (res) => res.once('data', () => res.destroy()));
await new Promise((r) => setTimeout(r, 300));
console.log('client left early: cursor released', closed);
server.close();
