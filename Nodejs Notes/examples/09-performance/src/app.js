// file: src/app.js
import express from 'express';
import { pinoHttp } from 'pino-http';
import { randomUUID } from 'node:crypto';
import { pbkdf2Sync } from 'node:crypto';
import { requestContext } from './context.js';
import { AppError } from './errors.js';
import { createCatalog, createFastSearch, searchSlow } from './catalog.js';

export function createApp({ logger, metrics, health, shedding, searchVersion = 'fast', leak = false }) {
  const app = express();
  const products = createCatalog();
  const fastSearch = createFastSearch(products);
  const seen = [];                                                  // used only by the leak demo
  class SearchEvent { constructor(q, headers, results) { this.q = q; this.at = Date.now(); this.headers = headers; this.results = results; } }

  app.disable('x-powered-by');
  if (process.env.INSTANCE) app.use((req, res, next) => { res.set('x-instance', process.env.INSTANCE); next(); });   // for the load-balancing demo
  // Health and metrics come first: never logged per request, never shed, never rate-limited.
  app.get('/health/live', health.live);
  app.get('/health/ready', health.ready);
  app.get('/metrics', metrics.handler);

  app.use((req, res, next) => {
    const requestId = req.get('x-request-id') ?? randomUUID();
    res.set('x-request-id', requestId);
    requestContext.run({ requestId }, next);
  });
  app.use(pinoHttp({ logger, genReqId: (req, res) => res.getHeader('x-request-id'), quietReqLogger: true }));
  app.use(metrics.middleware);
  if (shedding) app.use(shedding);

  app.get('/products/search', (req, res) => {
    const q = String(req.query.q ?? '').slice(0, 50);
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const results = searchVersion === 'slow' ? searchSlow(products, escaped) : fastSearch(q);
    if (leak) seen.push(new SearchEvent(q, { ...req.headers }, results));   // "for analytics": never sent, never cleared
    res.json({ count: results.length, results });
  });
  app.get('/products/:id', (req, res) => {
    const p = products[Number(req.params.id) - 1];
    if (!p) throw new AppError(404, 'NOT_FOUND', 'No such product');
    res.json(p);
  });
  // Deliberately blocking, for the demos: synchronous password hashing.
  app.post('/login-sync', (req, res) => {
    pbkdf2Sync('password', 'salt', 300_000, 64, 'sha512');
    res.json({ ok: true });
  });
  // A database that can run 10 queries at a time, 50 ms each; more wait in its queue (like a pool, chapter 7.7).
  const db = createFakeDatabase({ capacity: 10, queryMs: 50 });
  app.get('/orders/recent', async (req, res) => {
    await db.query();
    res.json({ orders: [] });
  });
  app.get('/slow-io', async (req, res) => {                          // a slow dependency: waiting, not computing
    await new Promise((r) => setTimeout(r, 200));
    res.json({ ok: true });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err instanceof AppError ? err.status : 500;
    if (status >= 500 && status !== 503) req.log.error({ err }, 'request failed');
    res.status(status).json({ error: { code: err.code ?? 'INTERNAL', message: status === 500 ? 'Something went wrong' : err.message } });
  });
  return app;
}

function createFakeDatabase({ capacity, queryMs }) {
  let running = 0;
  const waiting = [];
  const release = () => { running--; waiting.shift()?.(); };
  return {
    async query() {
      if (running >= capacity) await new Promise((r) => waiting.push(r));
      running++;
      try { await new Promise((r) => setTimeout(r, queryMs)); } finally { release(); }
    },
  };
}
