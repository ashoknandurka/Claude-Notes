// file: src/modules/orders/orders.service.js
// The service layer: one use case per method, written as the business steps. It coordinates the domain model,
// repositories, other modules and events, and knows nothing about HTTP (no req, no res, no status codes).
import { DomainError } from '../../shared/errors.js';
import { changeStatus, priceOrder } from './order.js';
import { shippingStrategies } from './shipping.js';

export function createOrdersService({ db, orders, catalog, payments, events, clock, ids, strategies = shippingStrategies }) {
  return {
    async placeOrder({ customerId, lines, shippingMethod, paymentToken }) {
      // 1. Price and reserve stock atomically: the order exists only if the stock was taken.
      const order = await db.transaction(async () => {
        const products = await catalog.getProducts(lines.map((l) => l.productId));
        const priced = priceOrder({ lines, products, shippingMethod, strategies });
        await catalog.reserve(lines);
        const created = { id: ids(), customerId, status: 'pending_payment', ...priced, createdAt: clock().toISOString() };
        await orders.save(created);
        return created;
      });

      // 2. Charge outside the transaction: never hold a database transaction open across a network call.
      let charge;
      try {
        charge = await payments.charge({ amountCents: order.totalCents, token: paymentToken, idempotencyKey: order.id });
      } catch (err) {
        // 3a. Compensate: give the stock back and record the failure, again atomically.
        await db.transaction(async () => {
          await catalog.release(order.lines);
          await orders.save(changeStatus(order, 'payment_failed'));
        });
        events.publish('order.payment_failed', { orderId: order.id, customerId, reason: err.code ?? 'error' });
        throw new DomainError('payment_failed', 'The payment was declined', { orderId: order.id });
      }

      // 3b. Success. Publish only after the commit: subscribers must never see an order that was rolled back.
      // Every write goes through db.transaction, even a single one: on a shared connection, a write made while
      // another request's transaction is open becomes part of that transaction (demos/shared-connection.mjs).
      const paid = { ...changeStatus(order, 'paid'), paymentId: charge.id };
      await db.transaction(() => orders.save(paid));
      events.publish('order.placed', { orderId: paid.id, customerId, totalCents: paid.totalCents });
      return paid;
    },

    async getOrder({ orderId, customerId }) {
      const order = await orders.findById(orderId);
      // Another customer's order is reported as missing, not forbidden: do not reveal that it exists (section 6.7).
      if (!order || order.customerId !== customerId) throw new DomainError('order_not_found', 'Order not found');
      return order;
    },
  };
}
