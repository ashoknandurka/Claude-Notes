// file: src/app.js
// The HTTP layer: routing, authentication stand-in, and the mapping from business errors to status codes.
import express from 'express';
import { z } from 'zod';
import { DomainError } from './shared/errors.js';
import { createOrdersRouter } from './modules/orders/index.js';

// Business error codes -> HTTP. The service throws codes; only this table knows about HTTP.
const statusFor = {
  order_not_found: 404,
  product_not_found: 422,
  invalid_quantity: 422,
  empty_order: 422,
  unknown_shipping_method: 422,
  out_of_stock: 409,
  payment_failed: 402,
};

export function createApp(container) {
  const app = express();
  app.use(express.json());
  // Stand-in for real authentication (chapter 6): the customer comes from a verified token in a real app.
  app.use((req, res, next) => {
    req.customerId = req.get('x-customer-id');
    if (!req.customerId) return res.status(401).json({ error: 'unauthenticated' });
    next();
  });
  app.use('/orders', createOrdersRouter(container));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'invalid_request', issues: err.issues });
    if (err instanceof DomainError) return res.status(statusFor[err.code] ?? 400).json({ error: err.code, message: err.message });
    console.error(err);
    res.status(500).json({ error: 'internal' });
  });
  return app;
}
