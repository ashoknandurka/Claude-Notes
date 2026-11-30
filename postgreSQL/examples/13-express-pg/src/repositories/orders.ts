// Placing an order: several statements that must succeed or fail together (chapter 9).
import type pg from 'pg';
import { pool, withTransaction } from '../db.js';
import { HttpError } from '../errors.js';

export interface OrderInput {
  customerId: number;
  items: { productId: number; quantity: number }[];
}

export async function placeOrder(input: OrderInput) {
  // Merge duplicate lines and sort by product id: consistent lock order prevents deadlocks (9.17).
  const qty = new Map<number, number>();
  for (const it of input.items) qty.set(it.productId, (qty.get(it.productId) ?? 0) + it.quantity);
  const productIds = [...qty.keys()].sort((a, b) => a - b);

  return withTransaction(async (tx) => {
    // 1. Lock the products we sell, in id order, and read current price and stock.
    const { rows: products } = await tx.query<{ id: number; price: string; stock: number }>(
      'SELECT id, price, stock FROM products WHERE id = ANY($1) ORDER BY id FOR UPDATE',
      [productIds],
    );
    if (products.length !== productIds.length) throw new HttpError(422, 'One or more products do not exist.');

    for (const p of products) {
      if (p.stock < qty.get(p.id)!) {
        throw new HttpError(409, `Not enough stock for product ${p.id}.`, { productId: p.id, available: p.stock });
      }
    }

    // 2. Create the order (a missing customer raises 23503 -> mapped by the constraint name).
    const { rows: [order] } = await tx.query<{ id: number; placedAt: Date }>(
      'INSERT INTO orders (customer_id) VALUES ($1) RETURNING id, placed_at AS "placedAt"',
      [input.customerId],
    );

    // 3. Insert all lines in ONE statement with unnest(), copying the current price (snapshot, 4.9).
    await tx.query(
      `INSERT INTO order_items (order_id, product_id, quantity, unit_price)
       SELECT $1, p.id, i.quantity, p.price
       FROM unnest($2::bigint[], $3::int[]) AS i(product_id, quantity)
       JOIN products p ON p.id = i.product_id`,
      [order.id, productIds, productIds.map((id) => qty.get(id))],
    );

    // 4. Decrement stock in one statement; CHECK (stock >= 0) is the last line of defence.
    await tx.query(
      `UPDATE products p SET stock = p.stock - i.quantity
       FROM unnest($1::bigint[], $2::int[]) AS i(product_id, quantity)
       WHERE p.id = i.product_id`,
      [productIds, productIds.map((id) => qty.get(id))],
    );

    return getOrder(order.id, tx);
  });
}

/** One query returning the order as nested JSON (chapter 6.18): no N+1. */
export async function getOrder(id: number, db: pg.Pool | pg.PoolClient = pool) {
  const { rows } = await db.query(
    `SELECT o.id, o.status, o.placed_at AS "placedAt",
            jsonb_build_object('id', c.id, 'name', c.full_name) AS customer,
            jsonb_agg(jsonb_build_object(
                'productId', oi.product_id, 'name', p.name,
                'quantity', oi.quantity, 'unitPrice', oi.unit_price::text) ORDER BY oi.product_id) AS items,
            sum(oi.quantity * oi.unit_price)::text AS total
     FROM orders o
     JOIN customers c    ON c.id = o.customer_id
     JOIN order_items oi ON oi.order_id = o.id
     JOIN products p     ON p.id = oi.product_id
     WHERE o.id = $1
     GROUP BY o.id, c.id`,
    [id],
  );
  if (!rows[0]) throw new HttpError(404, 'Order not found.');
  return rows[0];
}
