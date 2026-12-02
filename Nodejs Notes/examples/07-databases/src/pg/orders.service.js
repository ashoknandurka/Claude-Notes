// file: src/pg/orders.service.js
import { AppError } from '../db-errors.js';
import { withTransaction } from './transaction.js';

// The same operation as the MongoDB version: stock and order change together, or not at all.
export function createPgOrderService(pool) {
  return {
    async placeOrder(userId, items) {
      return withTransaction(pool, async (client) => {
        const lines = [];
        // Lock rows in a fixed order (by id): two orders for the same products cannot deadlock each other.
        for (const { productId, quantity } of [...items].sort((a, b) => a.productId - b.productId)) {
          const { rows } = await client.query(
            `UPDATE products SET stock = stock - $2 WHERE id = $1 AND stock >= $2
             RETURNING name, price_in_cents`, [productId, quantity]);
          if (rows.length === 0) throw new AppError(409, 'OUT_OF_STOCK', `Not enough stock for product ${productId}`);
          lines.push({ productId, name: rows[0].name, priceInCents: rows[0].price_in_cents, quantity });
        }
        const total = lines.reduce((sum, l) => sum + l.priceInCents * l.quantity, 0);
        const { rows: [order] } = await client.query(
          'INSERT INTO orders (user_id, total_in_cents) VALUES ($1, $2) RETURNING id, total_in_cents', [userId, total]);
        // One statement for all items: arrays as parameters, unnest() turns them into rows.
        await client.query(
          `INSERT INTO order_items (order_id, product_id, name, price_in_cents, quantity)
           SELECT $1, * FROM unnest($2::bigint[], $3::text[], $4::int[], $5::int[])`,
          [order.id, lines.map((l) => l.productId), lines.map((l) => l.name), lines.map((l) => l.priceInCents), lines.map((l) => l.quantity)]);
        return { id: Number(order.id), totalInCents: order.total_in_cents, items: lines };
      });
    },
  };
}
