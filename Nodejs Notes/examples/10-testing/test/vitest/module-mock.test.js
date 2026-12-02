// file: test/vitest/module-mock.test.js
// Module mocking: replace an import for the code under test. Needed only when the code does not take the dependency
// as a parameter. Here, forcing the pricing module to fail without building an invalid cart.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createCheckoutService } from '../../src/checkout/checkout.service.js';
import * as cart from '../../src/pricing/cart.js';

vi.mock('../../src/pricing/cart.js', async (importOriginal) => ({
  ...(await importOriginal()),
  calculateTotals: vi.fn(),
}));
afterEach(() => vi.useRealTimers());

describe('module mocking and fake timers in Vitest', () => {
  test('the service uses whatever calculateTotals returns', async () => {
    vi.mocked(cart.calculateTotals).mockReturnValue({ subtotal: 1, discount: 0, tax: 0, total: 1 });
    const charge = vi.fn().mockResolvedValue({ status: 'succeeded', id: 'ch' });
    const svc = createCheckoutService({ orders: { save: async (o) => o }, payments: { charge }, coupons: {} });
    await svc.placeOrder({ userId: 'u', items: [] });
    expect(charge).toHaveBeenCalledWith(expect.objectContaining({ amountInCents: 1 }));
  });

  test('fake timers set the system time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
    expect(new Date().getUTCFullYear()).toBe(2027);
  });
});
