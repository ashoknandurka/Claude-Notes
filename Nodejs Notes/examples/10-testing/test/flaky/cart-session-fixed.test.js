// file: test/flaky/cart-session-fixed.test.js
// The same tests, each with its own state.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const newCart = () => [];
test('adding an item gives one item', () => {
  const cart = newCart();
  cart.push({ sku: 'KB-1' });
  assert.equal(cart.length, 1);
});
test('adding two items gives two items', () => {
  const cart = newCart();
  cart.push({ sku: 'KB-1' }, { sku: 'MS-1' });
  assert.equal(cart.length, 2);
});
