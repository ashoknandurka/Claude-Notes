// file: src/modules/orders/orders.routes.js
import { Router } from 'express';
import { notFound } from '#lib/errors';
import { requireRole } from '#middleware/authorize';

// Authorization by ownership. Every query is scoped to the caller, unless the caller is an admin.
export function createOrdersRouter({ orders, authenticate }) {
  const router = Router();
  router.use(authenticate);

  router.get('/', async (req, res) => {
    const list = req.user.role === 'admin' ? await orders.all() : await orders.byUser(req.user.id);
    res.json({ data: list });
  });

  router.get('/:id', async (req, res) => {
    const order = await orders.findById(Number(req.params.id));
    // 404, not 403, for someone else's order: do not confirm that it exists.
    if (!order || (order.userId !== req.user.id && req.user.role !== 'admin')) throw notFound('Order');
    res.json({ data: order });
  });

  router.post('/:id/refund', requireRole('admin', 'support'), async (req, res) => {
    const order = await orders.findById(Number(req.params.id));
    if (!order) throw notFound('Order');
    res.json({ data: { ...order, status: 'refunded' } });
  });
  return router;
}

export function createOrdersRepository(rows = []) {
  return {
    all: async () => rows.map((r) => ({ ...r })),
    byUser: async (userId) => rows.filter((r) => r.userId === userId).map((r) => ({ ...r })),
    findById: async (id) => { const r = rows.find((o) => o.id === id); return r ? { ...r } : null; },
  };
}
