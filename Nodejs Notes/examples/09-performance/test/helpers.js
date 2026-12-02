// file: test/helpers.js
import { Writable } from 'node:stream';
import { createApp } from '../src/app.js';
import { createHealth } from '../src/health.js';
import { createLogger } from '../src/logger.js';
import { createMetrics } from '../src/metrics.js';

// A logger that writes JSON lines into an array.
export function memoryLogger(level = 'info') {
  const lines = [];
  const destination = new Writable({ write(chunk, _e, cb) { lines.push(...chunk.toString().trim().split('\n').map((l) => JSON.parse(l))); cb(); } });
  return { logger: createLogger({ level, destination }), lines };
}

export async function startApp(options = {}) {
  const { logger, lines } = memoryLogger();
  const health = options.health ?? createHealth();
  const metrics = createMetrics();
  const app = createApp({ logger, metrics, health, ...options });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  health.setReady();
  return { server, health, lines, url: `http://localhost:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
