// file: src/metrics.js
import client from 'prom-client';

// Prometheus metrics: the server exposes current values at /metrics; Prometheus scrapes them every few seconds.
export function createMetrics() {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry, eventLoopMonitoringPrecision: 10 });   // CPU, memory, GC, event loop lag
  const httpDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration',
    labelNames: ['method', 'route', 'status'],          // route pattern, NOT the URL: /products/:id, not /products/123
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });
  const inFlight = new client.Gauge({ name: 'http_requests_in_flight', help: 'Requests being processed', registers: [registry] });

  const middleware = (req, res, next) => {
    const end = httpDuration.startTimer();
    inFlight.inc();
    res.once('close', () => {
      inFlight.dec();
      end({ method: req.method, route: req.route?.path ? req.baseUrl + req.route.path : 'unmatched', status: res.statusCode });
    });
    next();
  };
  return { registry, middleware, handler: async (req, res) => res.type(registry.contentType).send(await registry.metrics()) };
}
