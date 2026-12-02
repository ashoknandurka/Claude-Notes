// file: test/jest/module-mock.test.js
// Module mocking with ES modules in Jest: jest.unstable_mockModule, and the import must come AFTER it, with await import().
import { expect, jest, test } from '@jest/globals';

jest.unstable_mockModule('../../src/pricing/cart.js', () => ({
  calculateTotals: jest.fn(() => ({ subtotal: 1, discount: 0, tax: 0, total: 1 })),
}));
const { createCheckoutService } = await import('../../src/checkout/checkout.service.js');

test('the service uses the mocked module', async () => {
  const charge = jest.fn(async () => ({ status: 'succeeded', id: 'ch' }));
  const svc = createCheckoutService({ orders: { save: async (o) => o }, payments: { charge }, coupons: {} });
  await svc.placeOrder({ userId: 'u', items: [] });
  expect(charge).toHaveBeenCalledWith(expect.objectContaining({ amountInCents: 1 }));
});
