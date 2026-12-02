// file: test/weak/cart.weak.test.js
// Weak tests: they run every line of cart.js (100% line coverage) but check almost nothing.
import { expect, test } from 'vitest';
import { calculateTotals, discountFor, subtotal } from '../../src/pricing/cart.js';

test('calculateTotals works', () => {
  const totals = calculateTotals([{ priceInCents: 1000, quantity: 2 }], {
    coupon: { type: 'percent', value: 10, minSubtotal: 1 },
  });
  expect(totals).toBeDefined();
  expect(totals.total).toBeGreaterThan(0);
});
test('fixed coupons and expiry run', () => {
  expect(discountFor({ type: 'fixed', value: 100 }, 1000, new Date())).toBeGreaterThan(0);
  expect(() => discountFor({ code: 'X', expiresAt: '2000-01-01' }, 1, new Date())).toThrow();
  expect(discountFor({ type: 'fixed', value: 1, minSubtotal: 100 }, 1, new Date())).toBe(0);
  expect(discountFor(null, 1, new Date())).toBe(0);
});
test('invalid input throws', () => {
  expect(() => subtotal([])).toThrow();
  expect(() => subtotal([{ priceInCents: -1, quantity: 1 }])).toThrow();
  expect(() => subtotal([{ priceInCents: 1, quantity: 0 }])).toThrow();
});
