// file: src/app.js
import express from 'express';
import { pinoHttp } from 'pino-http';

export function createApp({ config, logger, health }) {
  const app = express();
  app.disable('x-powered-by');
  // Behind N proxies, req.ip and req.protocol come from X-Forwarded-* set by those proxies, and from nobody else.
  app.set('trust proxy', config.trustProxy);

  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));          // liveness: the process can answer
  app.get('/readyz', (req, res) =>                                           // readiness: send me traffic
    health.ready ? res.json({ status: 'ready' }) : res.status(503).json({ status: 'not ready' }));
  app.get('/version', (req, res) => res.json(config.build));                // which build is this instance running?

  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url.startsWith('/healthz') || req.url.startsWith('/readyz') } }));

  const products = [{ id: 'p1', name: 'Mechanical keyboard', priceCents: 8999 }, { id: 'p2', name: 'USB-C dock', priceCents: 12999 }];
  app.get('/products', (req, res) => res.json({ data: products, servedBy: config.build.version }));
  app.get('/boom', () => { throw new Error('db password=hunter2 rejected by 10.0.3.7'); });

  app.use((req, res) => res.status(404).json({ error: 'not_found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    req.log.error({ err }, 'unhandled error');
    const status = err.status ?? 500;
    // In production, a 500 says nothing about the internals; the details are in the log, found by request id.
    const message = status < 500 || !config.isProd ? err.message : 'Internal Server Error';
    res.status(status).json({ error: message, requestId: req.id });
  });
  return app;
}
