// file: src/shutdown.js
// Graceful shutdown, in the order a load balancer and the clients need:
// 1. Mark not ready, so the load balancer stops sending new requests (it notices at its next health check).
// 2. Wait a little for that to happen; keep serving meanwhile.
// 3. Stop accepting connections; close idle keep-alive connections; let in-flight requests finish.
// 4. Close resources in reverse order of creation: queues and workers, then caches, then database pools.
// 5. If anything takes too long, exit anyway: the platform will SIGKILL us soon.
export function createShutdown({ server, health, cleanups = [], log, readinessDelayMs = 5_000, timeoutMs = 25_000, exit = process.exit }) {
  let started = null, closing = false;
  // Once closing, every response (including ones already in progress) tells the client not to reuse the connection.
  // Otherwise a client may send its next request just as the server closes that idle connection: ECONNRESET.
  server.on('request', (req, res) => {
    const writeHead = res.writeHead;
    res.writeHead = function (...args) {
      if (closing && !res.headersSent) res.setHeader('connection', 'close');
      return writeHead.apply(this, args);
    };
  });

  return function shutdown(reason, { exitCode = 0 } = {}) {
    if (started) return started;
    log.info({ reason }, 'shutdown: started');
    let forced = false;
    const deadline = setTimeout(() => {
      forced = true;
      log.error('shutdown: deadline reached, forcing exit');
      server.closeAllConnections();
      exit(1);
    }, timeoutMs);
    deadline.unref();

    started = (async () => {
      health.setShuttingDown();
      await new Promise((r) => setTimeout(r, readinessDelayMs));
      log.info('shutdown: closing server');
      closing = true;
      const closed = new Promise((resolve) => server.close(resolve));   // stops listening; resolves when all connections end
      // closeIdleConnections() closes only connections idle at THIS moment. Busy keep-alive connections are closed after
      // their response, because of the Connection: close header added above. Without that header, such a connection
      // stayed open, served new requests, and server.close() never resolved: the deadline had to kill the process.
      server.closeIdleConnections();
      await closed;
      for (const [name, cleanup] of [...cleanups].reverse()) {
        try { await cleanup(); log.info(`shutdown: closed ${name}`); } catch (err) { log.error({ err }, `shutdown: ${name} failed`); }
      }
      clearTimeout(deadline);
      if (forced) return;                                   // the deadline already decided the exit
      log.info('shutdown: complete');
      exit(exitCode);
    })();
    return started;
  };
}
