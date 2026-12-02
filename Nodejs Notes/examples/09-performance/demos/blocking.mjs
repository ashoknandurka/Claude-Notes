// file: demos/blocking.mjs
// A fast endpoint, measured alone and while another endpoint blocks the event loop.
import { load, loud, row, startServer } from './lib.mjs';

const server = await startServer({ ...loud, LOAD_SHEDDING: '0' });
await load(server.url, { path: '/products/1', duration: 2 });          // warm up: let the JIT optimize first
console.log(row('GET /products/1 alone', await load(server.url, { path: '/products/1', duration: 4 })));

const blocking = load(server.url, { path: '/login-sync', method: 'POST', connections: 2, duration: 4 });
const fast = load(server.url, { path: '/products/1', duration: 4 });
const [b, f] = await Promise.all([blocking, fast]);
console.log(row('GET /products/1 + sync hashing', f));
console.log(row('POST /login-sync (the blocker)', b));

const io = load(server.url, { path: '/slow-io', connections: 50, duration: 4 });
const fast2 = load(server.url, { path: '/products/1', duration: 4 });
const [i, f2] = await Promise.all([io, fast2]);
console.log(row('GET /products/1 + slow I/O', f2));
console.log(row('GET /slow-io (waiting 200 ms)', i));
await server.stop();
