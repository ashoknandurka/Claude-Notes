// file: events/domain-events.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEventBus } from './domain-events.mjs';
const tick = () => new Promise((r) => setImmediate(r));

test('a failing subscriber is logged and does not affect others or the publisher', async () => {
  const logged = [], seen = [];
  const bus = createEventBus({ log: (e) => logged.push(e) });
  bus.subscribe('order.placed', () => { throw new Error('sync fail'); });
  bus.subscribe('order.placed', async () => { throw new Error('async fail'); });
  bus.subscribe('order.placed', (o) => seen.push(o.id));
  assert.doesNotThrow(() => bus.publish('order.placed', { id: 'A1' }));
  await tick();
  assert.deepEqual(seen, ['A1']);
  assert.deepEqual(logged.map((l) => l.err).sort(), ['async fail', 'sync fail']);
});
test('subscribers cannot change the event for each other', async () => {
  const bus = createEventBus({ log: () => {} });
  let second;
  bus.subscribe('e', (p) => { p.total = 0; });
  bus.subscribe('e', (p) => { second = p.total; });
  const payload = { total: 10 };
  bus.publish('e', payload);
  await tick();
  assert.equal(second, 10);
  payload.total = 99;
  assert.equal(second, 10);
});
test('unsubscribe stops delivery', async () => {
  const bus = createEventBus();
  let n = 0;
  const off = bus.subscribe('e', () => { n++; });
  bus.publish('e', {}); off(); bus.publish('e', {});
  await tick();
  assert.equal(n, 1);
});
