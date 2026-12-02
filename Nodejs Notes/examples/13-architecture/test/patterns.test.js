// file: test/patterns.test.js
// The factory, the HTTP gateway it builds, the pipeline, and the event bus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPaymentGateway } from '../src/modules/payments/index.js';
import { pipeline, validate } from '../src/shared/pipeline.js';
import { createEventBus } from '../src/shared/events.js';

test('the factory refuses an unknown provider', () => {
  assert.throws(() => createPaymentGateway({ provider: 'paypal' }), /Unknown payment provider: paypal/);
});

test('the HTTP gateway sends the idempotency key and maps 402 to card_declined', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const declined = JSON.parse(init.body).source === 'tok_declined';
    return { status: declined ? 402 : 200, ok: !declined, json: async () => ({ id: 'ch_9' }) };
  };
  const gw = createPaymentGateway({ provider: 'http', url: 'https://pay.example', apiKey: 'k' }, { fetch: fakeFetch });
  assert.deepEqual(await gw.charge({ amountCents: 500, token: 'tok_visa', idempotencyKey: 'o-7' }), { id: 'ch_9' });
  assert.equal(calls[0].url, 'https://pay.example/charges');
  assert.equal(calls[0].headers['idempotency-key'], 'o-7');
  assert.equal(calls[0].headers.authorization, 'Bearer k');
  assert.deepEqual(calls[0].body, { amount: 500, currency: 'usd', source: 'tok_visa' });
  await assert.rejects(gw.charge({ amountCents: 500, token: 'tok_declined', idempotencyKey: 'o-8' }), { code: 'card_declined' });
});

test('pipeline steps run as an onion, and a step can stop the chain', async () => {
  const seen = [];
  const step = (name) => async (ctx, next) => { seen.push(`in ${name}`); const r = await next(); seen.push(`out ${name}`); return r; };
  const run = pipeline([step('a'), step('b')], async (input) => { seen.push(`handler ${input}`); return input * 2; });
  assert.equal(await run(21), 42);
  assert.deepEqual(seen, ['in a', 'in b', 'handler 21', 'out b', 'out a']);
  const guard = pipeline([async () => 'cached'], () => assert.fail('handler must not run'));
  assert.equal(await guard(1), 'cached');
  await assert.rejects(pipeline([], () => { throw new Error('sync throw'); })(1), /sync throw/);
});

test('validate passes the parsed input on: unknown fields removed, values as the schema defines them', async () => {
  const { z } = await import('zod');
  const run = pipeline([validate(z.object({ quantity: z.coerce.number() }))], async (input) => input);
  assert.deepEqual(await run({ quantity: '3', isAdmin: true }), { quantity: 3 });
});

test('event subscribers get a frozen copy and can unsubscribe', async () => {
  const bus = createEventBus({ log: () => {} });
  const got = [];
  const off = bus.subscribe('x', (e) => got.push(e));
  const payload = { n: 1 };
  bus.publish('x', payload);
  payload.n = 2;
  off();
  bus.publish('x', payload);
  assert.deepEqual(got, [{ n: 1 }]);
  assert.ok(Object.isFrozen(got[0]));
});
