// file: test/domain.test.js
// Pure domain code: no setup, no fakes, no I/O. These are the cheapest and fastest tests in the project.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeStatus, priceOrder } from '../src/modules/orders/order.js';
import { shippingStrategies } from '../src/modules/orders/shipping.js';

const products = new Map([
  ['kb-1', { id: 'kb-1', name: 'Keyboard', priceCents: 8_999, weightGrams: 1_200 }],
  ['cable-1', { id: 'cable-1', name: 'Cable', priceCents: 1_299, weightGrams: 50 }],
]);
const price = (lines, shippingMethod = 'standard', strategies = shippingStrategies) =>
  priceOrder({ lines, products, shippingMethod, strategies });

test('prices lines and adds shipping', () => {
  const o = price([{ productId: 'kb-1', quantity: 1 }, { productId: 'cable-1', quantity: 2 }], 'express');
  assert.equal(o.subtotalCents, 8_999 + 2 * 1_299);
  assert.equal(o.shippingCents, 999 + 200 * 2);            // 1.3 kg rounds up to 2 kg
  assert.equal(o.totalCents, o.subtotalCents + o.shippingCents);
  assert.deepEqual(o.lines[1], { productId: 'cable-1', name: 'Cable', quantity: 2, unitPriceCents: 1_299 });
});

test('shipping strategies', () => {
  const { standard, express, pickup } = shippingStrategies;
  assert.equal(standard.cost({ subtotalCents: 4_999 }), 499);
  assert.equal(standard.cost({ subtotalCents: 5_000 }), 0);     // free from 50.00
  assert.equal(express.cost({ weightGrams: 1_000 }), 1_199);
  assert.equal(express.cost({ weightGrams: 1_001 }), 1_399);
  assert.equal(pickup.cost({}), 0);
});

test('a new strategy needs no change to priceOrder (open/closed)', () => {
  const strategies = { ...shippingStrategies, drone: { label: 'Drone', cost: ({ weightGrams }) => (weightGrams <= 2_000 ? 1_500 : Infinity) } };
  assert.equal(price([{ productId: 'cable-1', quantity: 1 }], 'drone', strategies).shippingCents, 1_500);
});

test('rejects invalid orders with business error codes', () => {
  const code = (fn) => { try { fn(); } catch (err) { return err.code; } return 'no error'; };
  assert.equal(code(() => price([], 'standard')), 'empty_order');
  assert.equal(code(() => price([{ productId: 'kb-1', quantity: 1 }], 'teleport')), 'unknown_shipping_method');
  for (const quantity of [0, 21, 1.5]) assert.equal(code(() => price([{ productId: 'kb-1', quantity }])), 'invalid_quantity');
  assert.equal(price([{ productId: 'kb-1', quantity: 20 }]).subtotalCents, 20 * 8_999);
});

test('status changes follow the allowed transitions', () => {
  const pending = { id: 'o1', status: 'pending_payment' };
  assert.equal(changeStatus(pending, 'paid').status, 'paid');
  assert.equal(changeStatus(pending, 'payment_failed').status, 'payment_failed');
  assert.equal(pending.status, 'pending_payment');                 // returns a new object
  assert.throws(() => changeStatus({ status: 'paid' }, 'payment_failed'), { code: 'invalid_transition' });
});
