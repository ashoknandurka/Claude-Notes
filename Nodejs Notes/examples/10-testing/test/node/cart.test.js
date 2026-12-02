// file: test/node/cart.test.js
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { calculateTotals, discountFor, subtotal, PricingError } from '../../src/pricing/cart.js';

const item = (priceInCents, quantity = 1) => ({ priceInCents, quantity });

describe('subtotal', () => {
  test('adds price times quantity', () => {
    assert.equal(subtotal([item(4999, 2), item(1999)]), 11997);
  });
  // Table-driven: one test body, many cases.
  for (const [label, items, code] of [
    ['empty cart', [], 'EMPTY_CART'],
    ['not an array', null, 'EMPTY_CART'],
    ['negative price', [item(-1)], 'INVALID_PRICE'],
    ['fractional price', [item(10.5)], 'INVALID_PRICE'],
    ['zero quantity', [item(100, 0)], 'INVALID_QUANTITY'],
    ['quantity 100', [item(100, 100)], 'INVALID_QUANTITY'],
  ]) {
    test(`rejects ${label}`, () => {
      assert.throws(
        () => subtotal(items),
        (err) => err instanceof PricingError && err.code === code,
      );
    });
  }
  test('accepts the boundary values 1 and 99', () => {
    assert.equal(subtotal([item(1, 1), item(1, 99)]), 100);
  });
  test('accepts a free item (price 0)', () => {
    assert.equal(subtotal([item(0), item(500)]), 500);
  });
});

describe('discountFor', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  test('percent coupons round to the nearest cent', () => {
    assert.equal(discountFor({ type: 'percent', value: 10 }, 1005, now), 101); // 100.5 -> 101
  });
  test('fixed coupons never exceed the amount', () => {
    assert.equal(discountFor({ type: 'fixed', value: 5000 }, 3000, now), 3000);
  });
  test('below the minimum subtotal there is no discount; at the minimum there is', () => {
    const coupon = { type: 'fixed', value: 500, minSubtotal: 10000 };
    assert.equal(discountFor(coupon, 9999, now), 0);
    assert.equal(discountFor(coupon, 10000, now), 500);
  });
  test('a coupon is valid until its expiry instant, and not at it', () => {
    const coupon = { code: 'DIWALI', type: 'fixed', value: 100, expiresAt: '2026-12-02T10:00:00Z' };
    assert.equal(discountFor(coupon, 1000, new Date('2026-12-02T09:59:59.999Z')), 100);
    assert.throws(() => discountFor(coupon, 1000, now), {
      code: 'COUPON_EXPIRED',
      message: 'Coupon DIWALI has expired',
    });
  });
  test('no coupon, no discount', () => assert.equal(discountFor(null, 1000, now), 0));
});

describe('calculateTotals', () => {
  test('tax applies to the discounted amount', () => {
    const totals = calculateTotals([item(10000)], { coupon: { type: 'percent', value: 10 }, taxRatePercent: 18 });
    assert.deepEqual(totals, { subtotal: 10000, discount: 1000, tax: 1620, total: 10620 });
  });
  test('tax rounds half up', () => {
    assert.equal(calculateTotals([item(25)], { taxRatePercent: 18 }).tax, 5); // 4.5 -> 5
  });
  test('the default tax rate is 18%', () => {
    assert.equal(calculateTotals([item(100)]).tax, 18);
  });
});
