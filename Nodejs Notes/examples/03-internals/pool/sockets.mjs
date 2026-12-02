// file: pool/sockets.mjs
// 500 sockets waiting at once, and the number of threads does not change.
import { readdirSync } from 'node:fs';
import net from 'node:net';
const threads = () => readdirSync('/proc/self/task').length;
const server = net.createServer(() => {});
await new Promise((r) => server.listen(0, r));
await new Promise((resolve) => net.connect(server.address().port, resolve));
const before = threads();
let open = 0;
await Promise.all(Array.from({ length: 500 }, () => new Promise((resolve) => {
  net.connect(server.address().port, () => { open++; resolve(); });
})));
console.log({ open, threadsBefore: before, threadsAfter: threads() });
process.exit(0);
