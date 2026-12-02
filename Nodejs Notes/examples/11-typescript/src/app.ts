// file: src/app.ts
import express, { type ErrorRequestHandler } from 'express';
import { toAppError } from './errors.ts';
import { createProductRoutes } from './products/routes.ts';
import type { ProductRepository } from './products/repository.ts';

export function createApp({ products }: { products: ProductRepository }): express.Express {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.use((req, _res, next) => {                        // stands in for real authentication (chapter 6)
    const role = req.get('x-role');
    if (role === 'admin' || role === 'customer') req.user = { id: 'u1', role };
    next();
  });
  app.use('/products', createProductRoutes(products));

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    const appError = toAppError(err);                  // err is `any` in Express's types: convert it immediately
    res.status(appError.status).json({ error: { code: appError.code, message: appError.message, details: appError.details } });
  };
  app.use(errorHandler);
  return app;
}
