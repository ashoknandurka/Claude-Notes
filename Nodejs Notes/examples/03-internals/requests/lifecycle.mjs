// file: requests/lifecycle.mjs
import http from 'node:http';
import net from 'node:net';
const t0 = performance.now();
const log = (m) => console.log(String(Math.round((performance.now() - t0) / 50) * 50).padStart(4), 'ms', m);

const server = http.createServer(async (req, res) => {
  log(`request event: ${req.method} ${req.url}, body not here yet`);
  let bytes = 0;
  for await (const chunk of req) { bytes += chunk.length; log(`body chunk: ${chunk.length} bytes`); }
  log(`body complete: ${bytes} bytes`);
  res.on('finish', () => log('finish: response handed to the OS'));
  res.on('close', () => log('close: this exchange is over'));
  res.end('ok');
});
server.on('connection', () => log('connection event: TCP accepted'));
await new Promise((r) => server.listen(0, r));

const socket = net.connect(server.address().port);     // a slow client, by hand
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await wait(100); socket.write('POST /orders HTTP/1.1\r\nHost: x\r\n');
await wait(100); socket.write('Content-Length: 10\r\n\r\n');
await wait(100); socket.write('hello');
await wait(100); socket.write('world');
await wait(100); socket.destroy(); server.close();
