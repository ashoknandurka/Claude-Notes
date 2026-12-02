// file: src/modules/orders/orders.repository.js
export function createMemoryOrderRepository({ state }) {
  return {
    async save(order) { state.orders.set(order.id, structuredClone(order)); },
    async findById(id) { const o = state.orders.get(id); return o ? structuredClone(o) : null; },
  };
}

export function createSqliteOrderRepository({ db }) {
  const upsert = db.prepare(`INSERT INTO orders (id, customer_id, status, body) VALUES (?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET status = excluded.status, body = excluded.body`);
  const byId = db.prepare('SELECT body FROM orders WHERE id = ?');
  return {
    async save(o) { upsert.run(o.id, o.customerId, o.status, JSON.stringify(o)); },
    async findById(id) { const r = byId.get(id); return r ? JSON.parse(r.body) : null; },
  };
}
