// file: src/app.js
import express from 'express';
import { PricingError } from './pricing/cart.js';
import { CheckoutError } from './checkout/checkout.service.js';

export function createApp({ checkout }) {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.userId = req.get('x-user-id');
    next();
  }); // stands in for real authentication (chapter 6)

  app.post('/orders', async (req, res) => {
    if (!req.userId) return res.status(401).json({ error: { code: 'UNAUTHENTICATED' } });
    const order = await checkout.placeOrder({
      userId: req.userId,
      items: req.body.items,
      couponCode: req.body.couponCode,
    });
    res.status(201).location(`/orders/${order.id}`).json({ data: order });
  });
  app.get('/orders/:id', async (req, res) => {
    const order = await checkout.getOrder(req.params.id);
    if (!order || order.userId !== req.userId) return res.status(404).json({ error: { code: 'NOT_FOUND' } });
    res.json({ data: order });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof PricingError) return res.status(422).json({ error: { code: err.code, message: err.message } });
    if (err instanceof CheckoutError)
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'INVALID_JSON' } });
    res.status(500).json({ error: { code: 'INTERNAL' } });
  });
  return app;
}
