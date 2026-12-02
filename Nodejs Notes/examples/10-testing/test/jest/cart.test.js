// file: test/jest/cart.test.js
// The same style in Jest. Jest runs ES modules only with node --experimental-vm-modules (see package.json).
import { describe, expect, jest, test } from '@jest/globals';
import { calculateTotals, subtotal } from '../../src/pricing/cart.js';

describe('cart in Jest', () => {
  test('subtotal', () => expect(subtotal([{ priceInCents: 4999, quantity: 2 }])).toBe(9998));
  test.each([
    [[], 'EMPTY_CART'],
    [[{ priceInCents: -1, quantity: 1 }], 'INVALID_PRICE'],
  ])('rejects %j', (items, code) => {
    expect(() => subtotal(items)).toThrow(expect.objectContaining({ code }));
  });
  test('totals', () =>
    expect(
      calculateTotals([{ priceInCents: 10000, quantity: 1 }], { coupon: { type: 'percent', value: 10 } }).total,
    ).toBe(10620));
  test('a mock function records calls', () => {
    const spy = jest.fn((x) => x * 2);
    spy(21);
    expect(spy).toHaveBeenCalledWith(21);
    expect(spy.mock.results[0].value).toBe(42);
  });
});
