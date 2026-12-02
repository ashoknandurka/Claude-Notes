// file: src/health.js
// Liveness: "is this process able to work at all?" If not, restart it. Never depends on other services.
// Readiness: "should this instance get traffic now?" False while starting, shutting down, or when a required
// dependency is unreachable. The load balancer stops sending requests; nothing is restarted.
export function createHealth({ checks = {}, timeoutMs = 1_000 } = {}) {
  let state = 'starting';                              // starting -> ready -> shutting-down

  async function runChecks() {
    const results = await Promise.all(Object.entries(checks).map(async ([name, check]) => {
      try {
        await Promise.race([check(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs).unref())]);
        return [name, 'ok'];
      } catch (err) {
        return [name, `failed: ${err.message}`];
      }
    }));
    return Object.fromEntries(results);
  }

  return {
    setReady: () => { state = 'ready'; },
    setShuttingDown: () => { state = 'shutting-down'; },
    get state() { return state; },
    live: (req, res) => res.json({ status: 'ok' }),
    ready: async (req, res) => {
      if (state !== 'ready') return res.status(503).json({ status: state });
      const results = await runChecks();
      const ok = Object.values(results).every((r) => r === 'ok');
      res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'degraded', checks: results });
    },
  };
}
