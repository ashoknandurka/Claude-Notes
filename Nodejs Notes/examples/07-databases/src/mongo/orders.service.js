// file: src/mongo/orders.service.js
import mongoose from 'mongoose';
import { AppError } from '../db-errors.js';

// Places an order: checks and decrements stock for every item, then creates the order, in one transaction.
export function createMongoOrderService(conn, { Product, Order }) {
  return {
    async placeOrder(userId, items) {
      return conn.transaction(async (session) => {          // retries on transient errors, commits or aborts
        const lines = [];
        for (const { productId, quantity } of items) {
          // Check and change in ONE operation: the filter only matches if enough stock remains.
          const product = await Product.findOneAndUpdate(
            { _id: productId, stock: mongoose.trusted({ $gte: quantity }) },   // see products.repository.js
            { $inc: { stock: -quantity } },
            { returnDocument: 'after', session, projection: { name: 1, priceInCents: 1 } },
          ).lean();
          if (!product) throw new AppError(409, 'OUT_OF_STOCK', `Not enough stock for product ${productId}`);
          lines.push({ productId, name: product.name, priceInCents: product.priceInCents, quantity });
        }
        const totalInCents = lines.reduce((sum, l) => sum + l.priceInCents * l.quantity, 0);
        const [order] = await Order.create([{ userId, items: lines, totalInCents }], { session });
        return order.toObject();
      });
    },
  };
}
