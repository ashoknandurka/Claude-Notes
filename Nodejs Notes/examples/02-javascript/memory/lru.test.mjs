// file: memory/lru.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LruCache } from './lru.mjs';
test('evicts the least recently used key', () => {
  const c = new LruCache(2, 1000); c.set('a', 1); c.set('b', 2); c.get('a'); c.set('c', 3);
  assert.deepEqual([c.get('a'), c.get('b'), c.get('c'), c.size], [1, undefined, 3, 2]);
});
test('updating a key does not evict another', () => {
  const c = new LruCache(2, 1000); c.set('a', 1); c.set('b', 2); c.set('b', 3);
  assert.deepEqual([c.get('a'), c.get('b')], [1, 3]);
});
test('expires at the TTL and frees the entry', () => {
  let t = 0; const c = new LruCache(2, 10, () => t); c.set('a', 1);
  t = 9; assert.equal(c.get('a'), 1);
  t = 10; assert.equal(c.get('a'), undefined); assert.equal(c.size, 0);
});
test('rejects a bad size', () => { assert.throws(() => new LruCache(0, 1), RangeError); });
