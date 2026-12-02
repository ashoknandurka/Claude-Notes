// file: src/server.js
// Process entry point: configuration, logging, HTTP server, signals. Chapter 9.10 explains the shutdown sequence in detail.
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { ConfigError, describeConfig, loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createApp } from './app.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  console.error(err.message);       // no logger yet: the log level itself is configuration
  process.exit(78);                 // EX_CONFIG: a distinct code makes "bad config" easy to spot in restart loops
}

const logger = createLogger(config);
const health = { ready: false };
const server = http.createServer(createApp({ config, logger, health }));
server.keepAliveTimeout = 65_000;   // longer than the load balancer's idle timeout (chapter 9.6)

// Once closing, every response tells the client not to reuse its connection, so server.close() can finish (chapter 9.10).
let closing = false;
server.prependListener('request', (req, res) => {
  const writeHead = res.writeHead;
  res.writeHead = function (...args) {
    if (closing && !res.headersSent) res.setHeader('connection', 'close');
    return writeHead.apply(this, args);
  };
});

server.listen(config.port, () => {
  health.ready = true;
  logger.info({ config: describeConfig(config), node: process.version, pid: process.pid }, 'listening');
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutdown: started');
  setTimeout(() => { logger.error('shutdown: timed out'); process.exit(1); }, config.shutdownTimeoutMs).unref();
  health.ready = false;                       // the load balancer stops sending new requests...
  await sleep(config.readinessDelayMs);       // ...after its next health check
  closing = true;
  server.close(() => {                        // resolves when in-flight requests have finished
    logger.info('shutdown: complete');
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.once('SIGTERM', () => shutdown('SIGTERM'));   // docker stop, Kubernetes, systemd
process.once('SIGINT', () => shutdown('SIGINT'));     // Ctrl+C
process.on('unhandledRejection', (err) => { logger.fatal({ err }, 'unhandled rejection'); process.exit(1); });
process.on('uncaughtException', (err) => { logger.fatal({ err }, 'uncaught exception'); process.exit(1); });
