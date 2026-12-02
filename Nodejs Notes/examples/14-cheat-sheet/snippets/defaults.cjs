// file: snippets/defaults.cjs   Defaults worth knowing, read from the running Node version.
const http = require('node:http');
const events = require('node:events');

const server = http.createServer();
console.log({
  node: process.version,
  'server.keepAliveTimeout': server.keepAliveTimeout,
  'server.headersTimeout': server.headersTimeout,
  'server.requestTimeout': server.requestTimeout,
  'http.maxHeaderSize': http.maxHeaderSize,
  'globalAgent.keepAlive': http.globalAgent.keepAlive,
  'events.defaultMaxListeners': events.defaultMaxListeners,
  'Error.stackTraceLimit': Error.stackTraceLimit,
  UV_THREADPOOL_SIZE: process.env.UV_THREADPOOL_SIZE ?? 'unset: 4 threads',
});

// The longest timer: 2^31 - 1 ms (about 24.8 days). Longer values fire after 1 ms, with only a warning.
const start = Date.now();
setTimeout(() => console.log(`a "25-day" timer fired after ${Date.now() - start} ms`), 25 * 24 * 60 * 60 * 1000);
