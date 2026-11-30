// Entry point: start the HTTP server and shut down cleanly.
import { app } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';

const server = app.listen(config.PORT, () => {
  console.log(`shop-api listening on http://localhost:${config.PORT}`);
});

async function shutdown(signal: string) {
  console.log(`${signal} received: closing HTTP server, then the database pool`);
  server.close(async () => {          // stop accepting requests, finish in-flight ones
    await pool.end();                 // wait for checked-out clients, close all connections
    console.log('shutdown complete');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();   // hard limit
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));  // Docker / Kubernetes stop
process.on('SIGINT', () => void shutdown('SIGINT'));    // Ctrl+C
