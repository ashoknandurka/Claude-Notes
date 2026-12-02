// file: errors/fatal.mjs
import http from 'node:http';
const server = http.createServer((_req, res) => res.end('ok')).listen(0);
let closing = false;
function fatal(kind, err) {
  console.error(`fatal ${kind}: ${err?.message ?? err}`);
  process.exitCode = 1;
  if (closing) return;
  closing = true;
  server.close(() => console.error('drained, exiting'));
  setTimeout(() => process.exit(1), 5000).unref();   // do not hang forever
}
process.on('uncaughtException', (e) => fatal('uncaughtException', e));
process.on('unhandledRejection', (e) => fatal('unhandledRejection', e));
setTimeout(() => { null.price; }, 20);               // a bug
