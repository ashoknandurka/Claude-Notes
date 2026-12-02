// file: src/app.js
import express from 'express';
import { accessLog } from '#middleware/access-log';
import { errorHandler, notFoundHandler } from '#middleware/errors';
import { createRateLimiter } from '#middleware/rate-limit';
import { requestId } from '#middleware/request-id';
import { requireBodyType } from '#middleware/require-body-type';
import { createProductsRepository } from './modules/products/products.repository.js';
import { createProductsRouter, createProductsRouterV2 } from './modules/products/products.routes.js';
import { createProductsService } from './modules/products/products.service.js';
import { createUploadsRouter } from './modules/uploads/uploads.routes.js';

export function createApp({ config, repository = createProductsRepository(), log, rateLimitStore } = {}) {
  const app = express();
  const products = createProductsService(repository);

  app.disable('x-powered-by');                         // do not advertise the framework
  app.set('trust proxy', config.TRUST_PROXY);          // needed for the real client IP behind a proxy
  app.set('query parser', 'simple');                   // the Express 5 default, stated on purpose

  // 1. Middleware for every request, in order.
  app.use(requestId);
  app.use(accessLog({ write: log?.access }));
  app.get('/health', (req, res) => res.json({ status: 'ok' }));    // before the rate limit
  app.use('/api', createRateLimiter({ limit: config.RATE_LIMIT_PER_MINUTE, store: rateLimitStore }));
  app.use('/api', requireBodyType('application/json', 'multipart/form-data'), express.json({ limit: '100kb' }));

  // 2. Routes, by version.
  app.use('/api/v1/products', createProductsRouter(products));
  app.use('/api/v1/products', createUploadsRouter({ uploadsDir: config.UPLOADS_DIR, productsService: products }));
  app.use('/api/v2/products', createProductsRouterV2(products));

  // 3. Nothing matched, then errors. Order matters: these must be last.
  app.use(notFoundHandler);
  app.use(errorHandler({ log: log?.error }));
  return app;
}
