// file: test/flaky/cart-session.test.js
// Order-dependent tests: they pass in the written order, and fail when shuffled (node --test --test-randomize).
import assert from 'node:assert/strict';
import { test } from 'node:test';

const cart = []; // shared, mutable state at module level

test('adding an item gives one item', () => {
  cart.push({ sku: 'KB-1' });
  assert.equal(cart.length, 1);
});
test('adding another item gives two items', () => {
  cart.push({ sku: 'MS-1' });
  assert.equal(cart.length, 2); // only true if the test above ran first
});
test('a new cart is empty', () => {
  assert.equal([].length, 0);
});
