// file: src/server.js
import { createApp } from './app.js';
import { createHealth } from './health.js';
import { loadShedding } from './load-shedding.js';
import { createLogger } from './logger.js';
import { createMetrics } from './metrics.js';
import { createShutdown } from './shutdown.js';

const logger = createLogger();
const metrics = createMetrics();
const health = createHealth({ checks: { /* database: () => pool.query('SELECT 1'), redis: () => redis.ping() */ } });
const shedding = process.env.LOAD_SHEDDING === '0' ? null : loadShedding({
  maxInFlight: Number(process.env.MAX_IN_FLIGHT ?? 200), maxEventLoopDelayMs: Number(process.env.MAX_LOOP_DELAY_MS ?? 200),
});
const app = createApp({ logger, metrics, health, shedding,
  searchVersion: process.env.SEARCH ?? 'fast', leak: process.env.LEAK === '1' });

const server = app.listen(Number(process.env.PORT ?? 3000), () => {
  health.setReady();
  logger.info({ port: server.address().port, pid: process.pid }, 'listening');
});
server.keepAliveTimeout = 65_000;                     // above the load balancer's idle timeout (3.1)
server.headersTimeout = 66_000;

const shutdown = createShutdown({
  server, health, log: logger,
  readinessDelayMs: Number(process.env.READINESS_DELAY_MS ?? 5_000),
  timeoutMs: Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 25_000),
  cleanups: [
    // ['database pool', () => pool.end()], ['redis', () => redis.quit()], ['email worker', () => worker.close()],
    ['load shedding', () => shedding?.stop()],
  ],
});
process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));
// After an uncaught error the process state is unknown (2.9): stop taking traffic, drain, exit with 1.
process.on('uncaughtException', (err) => { logger.fatal({ err }, 'uncaught exception'); shutdown('uncaughtException', { exitCode: 1 }); });
process.on('unhandledRejection', (err) => { logger.fatal({ err }, 'unhandled rejection'); shutdown('unhandledRejection', { exitCode: 1 }); });
