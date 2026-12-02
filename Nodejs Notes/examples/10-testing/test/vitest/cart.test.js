// file: test/vitest/cart.test.js
import { describe, expect, test } from 'vitest';
import { calculateTotals, discountFor, subtotal } from '../../src/pricing/cart.js';

const item = (priceInCents, quantity = 1) => ({ priceInCents, quantity });
const now = new Date('2026-12-02T10:00:00Z');

describe('subtotal', () => {
  test('adds price times quantity', () => expect(subtotal([item(4999, 2), item(1999)])).toBe(11997));
  test.each([
    ['empty cart', [], 'EMPTY_CART'],
    ['not an array', null, 'EMPTY_CART'],
    ['negative price', [item(-1)], 'INVALID_PRICE'],
    ['fractional price', [item(10.5)], 'INVALID_PRICE'],
    ['zero quantity', [item(100, 0)], 'INVALID_QUANTITY'],
    ['quantity 100', [item(100, 100)], 'INVALID_QUANTITY'],
  ])('rejects %s', (_label, items, code) => {
    expect(() => subtotal(items)).toThrow(expect.objectContaining({ code }));
  });
  test('accepts the boundary values 1 and 99', () => expect(subtotal([item(1, 1), item(1, 99)])).toBe(100));
  test('accepts a free item (price 0)', () => expect(subtotal([item(0), item(500)])).toBe(500)); // added after mutation testing
});

describe('discountFor', () => {
  test('percent coupons round to the nearest cent', () =>
    expect(discountFor({ type: 'percent', value: 10 }, 1005, now)).toBe(101));
  test('fixed coupons never exceed the amount', () =>
    expect(discountFor({ type: 'fixed', value: 5000 }, 3000, now)).toBe(3000));
  test('minimum subtotal boundary', () => {
    const coupon = { type: 'fixed', value: 500, minSubtotal: 10000 };
    expect(discountFor(coupon, 9999, now)).toBe(0);
    expect(discountFor(coupon, 10000, now)).toBe(500);
  });
  test('valid until the expiry instant, not at it', () => {
    const coupon = { code: 'DIWALI', type: 'fixed', value: 100, expiresAt: '2026-12-02T10:00:00Z' };
    expect(discountFor(coupon, 1000, new Date('2026-12-02T09:59:59.999Z'))).toBe(100);
    expect(() => discountFor(coupon, 1000, now)).toThrow('Coupon DIWALI has expired'); // users see this message
  });
  test('no coupon, no discount', () => expect(discountFor(null, 1000, now)).toBe(0));
});

describe('calculateTotals', () => {
  test('tax applies to the discounted amount', () => {
    expect(calculateTotals([item(10000)], { coupon: { type: 'percent', value: 10 } })).toEqual({
      subtotal: 10000,
      discount: 1000,
      tax: 1620,
      total: 10620,
    });
  });
  test('tax rounds half up', () => expect(calculateTotals([item(25)]).tax).toBe(5));
  test('the default tax rate is 18%', () => expect(calculateTotals([item(100)]).tax).toBe(18));
  test('the result shape is stable', () => {
    expect(calculateTotals([item(999, 3)], { now })).toMatchInlineSnapshot(`
      {
        "discount": 0,
        "subtotal": 2997,
        "tax": 539,
        "total": 3536,
      }
    `);
  });
});
