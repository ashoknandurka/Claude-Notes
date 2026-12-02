// file: src/checkout/checkout.service.js
import { calculateTotals } from '../pricing/cart.js';

export class CheckoutError extends Error {
  constructor(status, code, message, { cause } = {}) {
    super(message, { cause });
    this.name = 'CheckoutError';
    this.status = status;
    this.code = code;
  }
}

// Every dependency is a parameter: tests pass fakes, production passes real ones (chapter 13: dependency injection).
export function createCheckoutService({
  orders,
  payments,
  coupons,
  clock = () => new Date(),
  newId = () => crypto.randomUUID(),
  log = () => {},
}) {
  return {
    async placeOrder({ userId, items, couponCode }) {
      const coupon = couponCode ? await coupons.find(couponCode) : null;
      if (couponCode && !coupon) throw new CheckoutError(422, 'UNKNOWN_COUPON', `Unknown coupon ${couponCode}`);
      const totals = calculateTotals(items, { coupon, now: clock() });
      const orderId = newId();

      const charge = await payments.charge({ amountInCents: totals.total, idempotencyKey: `order-${orderId}` });
      if (charge.status === 'declined') throw new CheckoutError(402, 'PAYMENT_DECLINED', 'The payment was declined');

      try {
        return await orders.save({
          id: orderId,
          userId,
          items,
          ...totals,
          paymentId: charge.id,
          createdAt: clock().toISOString(),
        });
      } catch (err) {
        // The customer was charged but the order was not saved: give the money back (a compensating action, 8.10).
        log({ msg: 'order save failed, refunding', orderId, err: err.message });
        await payments.refund({ paymentId: charge.id, idempotencyKey: `refund-${orderId}` });
        throw new CheckoutError(503, 'ORDER_NOT_SAVED', 'The order could not be saved; the payment was refunded', {
          cause: err,
        });
      }
    },
    getOrder: (id) => orders.findById(id),
  };
}
