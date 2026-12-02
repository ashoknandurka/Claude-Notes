// file: src/checkout/orders.repository.js
export function createMemoryOrders() {
  const rows = new Map();
  return {
    async save(order) {
      rows.set(order.id, structuredClone(order));
      return structuredClone(order);
    },
    async findById(id) {
      return rows.has(id) ? structuredClone(rows.get(id)) : null;
    },
  };
}

export function createPgOrders(db) {
  const toOrder = (r) =>
    r && {
      id: r.id,
      userId: r.user_id,
      total: r.total,
      paymentId: r.payment_id,
      createdAt: r.created_at.toISOString(),
    };
  return {
    async save(o) {
      const { rows } = await db.query(
        'INSERT INTO orders (id, user_id, total, payment_id, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [o.id, o.userId, o.total, o.paymentId, o.createdAt],
      );
      return toOrder(rows[0]);
    },
    async findById(id) {
      return toOrder((await db.query('SELECT * FROM orders WHERE id = $1', [id])).rows[0] ?? null);
    },
  };
}
