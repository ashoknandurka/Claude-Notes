// file: test/node/checkout.service.test.js
import assert from 'node:assert/strict';
import { beforeEach, describe, mock, test } from 'node:test';
import { createCheckoutService } from '../../src/checkout/checkout.service.js';
import { createMemoryOrders } from '../../src/checkout/orders.repository.js';

// Fakes: small working implementations. Spies (mock.fn) record how they were called.
let payments, orders, coupons, service;
beforeEach(() => {
  payments = {
    charge: mock.fn(async () => ({ status: 'succeeded', id: 'ch_1' })),
    refund: mock.fn(async () => ({ status: 'succeeded', id: 're_1' })),
  };
  orders = createMemoryOrders();
  coupons = { find: async (code) => ({ SAVE10: { code, type: 'percent', value: 10 } })[code] ?? null };
  service = createCheckoutService({
    orders,
    payments,
    coupons,
    clock: () => new Date('2026-12-02T10:00:00Z'), // a fixed clock: the same result every run
    newId: () => 'order-1',
  });
});
const items = [{ priceInCents: 10000, quantity: 1 }];

describe('placeOrder', () => {
  test('charges the total once, with an idempotency key, and saves the order', async () => {
    const order = await service.placeOrder({ userId: 'u1', items, couponCode: 'SAVE10' });
    assert.equal(order.total, 10620);
    assert.equal(payments.charge.mock.callCount(), 1);
    assert.deepEqual(payments.charge.mock.calls[0].arguments, [
      { amountInCents: 10620, idempotencyKey: 'order-order-1' },
    ]);
    assert.deepEqual(await service.getOrder('order-1'), order);
    assert.equal(order.createdAt, '2026-12-02T10:00:00.000Z');
  });

  test('a declined payment is a 402 and nothing is saved', async () => {
    payments.charge.mock.mockImplementation(async () => ({ status: 'declined', id: null }));
    await assert.rejects(service.placeOrder({ userId: 'u1', items }), { status: 402, code: 'PAYMENT_DECLINED' });
    assert.equal(await service.getOrder('order-1'), null);
  });

  test('an unknown coupon or an invalid cart is rejected before any charge', async () => {
    await assert.rejects(service.placeOrder({ userId: 'u1', items, couponCode: 'NOPE' }), { code: 'UNKNOWN_COUPON' });
    await assert.rejects(service.placeOrder({ userId: 'u1', items: [] }), { code: 'EMPTY_CART' });
    assert.equal(payments.charge.mock.callCount(), 0);
  });

  test('if saving fails after charging, the payment is refunded (compensation)', async () => {
    orders.save = async () => {
      throw new Error('database unavailable');
    };
    const log = mock.fn();
    service = createCheckoutService({ orders, payments, coupons, newId: () => 'order-2', log });
    await assert.rejects(
      service.placeOrder({ userId: 'u1', items }),
      (err) => err.code === 'ORDER_NOT_SAVED' && err.cause.message === 'database unavailable',
    );
    assert.deepEqual(payments.refund.mock.calls[0].arguments, [
      { paymentId: 'ch_1', idempotencyKey: 'refund-order-2' },
    ]);
    assert.equal(log.mock.callCount(), 1);
  });

  test('a payment provider error propagates, and nothing is saved', async () => {
    payments.charge.mock.mockImplementationOnce(async () => {
      throw new Error('provider returned 500');
    });
    await assert.rejects(service.placeOrder({ userId: 'u1', items }), /provider returned 500/);
    assert.equal(await service.getOrder('order-1'), null);
    assert.equal(payments.refund.mock.callCount(), 0);
  });
});

describe('time-dependent behaviour with mock timers', () => {
  test('Date can be frozen without injecting a clock', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T23:59:59.999Z') });
    const expiring = { code: 'NYE', type: 'fixed', value: 100, expiresAt: '2027-01-01T00:00:00Z' };
    const svc = createCheckoutService({ orders, payments, coupons: { find: async () => expiring } });
    assert.equal((await svc.placeOrder({ userId: 'u1', items, couponCode: 'NYE' })).discount, 100);
    t.mock.timers.tick(1); // one millisecond later
    await assert.rejects(svc.placeOrder({ userId: 'u1', items, couponCode: 'NYE' }), { code: 'COUPON_EXPIRED' });
  });
});
