// file: src/modules/orders/orders.controller.js
// The controller (the C in MVC): translates HTTP to a service call and the result back to HTTP. No business rules.
import express from 'express';

// The "view" of an API: what clients see, decoupled from how the order is stored.
export const presentOrder = (o) => ({
  id: o.id,
  status: o.status,
  lines: o.lines.map((l) => ({ productId: l.productId, name: l.name, quantity: l.quantity, unitPrice: l.unitPriceCents / 100 })),
  shipping: { method: o.shippingMethod, price: o.shippingCents / 100 },
  total: o.totalCents / 100,
  createdAt: o.createdAt,
});

export function createOrdersRouter({ placeOrder, getOrder }) {
  const router = express.Router();
  router.post('/', async (req, res) => {
    const order = await placeOrder({ ...req.body, customerId: req.customerId });
    res.status(201).location(`/orders/${order.id}`).json(presentOrder(order));
  });
  router.get('/:id', async (req, res) => {
    res.json(presentOrder(await getOrder({ orderId: req.params.id, customerId: req.customerId })));
  });
  return router;
}
