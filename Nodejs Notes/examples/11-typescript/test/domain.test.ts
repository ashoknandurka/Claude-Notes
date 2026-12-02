// file: test/domain.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cents, describePayment, type PaymentResult } from '../src/domain.ts';
import { err, indexBy, mapResult, ok } from '../src/result.ts';
import { AppError, toAppError } from '../src/errors.ts';

test('cents() validates at the boundary where a plain number becomes Cents', () => {
  assert.equal(cents(4999), 4999);
  assert.throws(() => cents(-1), RangeError);
  assert.throws(() => cents(10.5), RangeError);
});

test('every payment status is described', () => {
  const results: PaymentResult[] = [
    { status: 'succeeded', paymentId: 'ch_1', amount: cents(500) },
    { status: 'declined', reason: 'card_expired' },
    { status: 'pending', checkAgainAt: new Date('2026-12-02T10:00:00Z') },
  ];
  assert.deepEqual(results.map(describePayment), ['paid 500 cents (ch_1)', 'declined: card_expired', 'pending until 2026-12-02T10:00:00.000Z']);
  assert.throws(() => describePayment({ status: 'refunded' } as unknown as PaymentResult), /Unhandled case/);   // only reachable by lying to the compiler
});

test('Result and generic helpers', () => {
  assert.deepEqual(mapResult(ok(2), (n) => n * 10), { ok: true, value: 20 });
  const failed = err(new Error('x'));
  assert.equal(mapResult(failed, (n: number) => n * 10), failed);
  assert.equal(indexBy([{ id: 'a', n: 1 }, { id: 'b', n: 2 }]).get('b')?.n, 2);
});

test('toAppError narrows unknown values', () => {
  assert.equal(toAppError(new AppError(409, 'CONFLICT', 'x')).status, 409);
  assert.equal(toAppError({ status: 413, expose: true, message: 'too large' }).code, 'PAYLOAD_TOO_LARGE');
  assert.equal(toAppError('a string was thrown').status, 500);
  assert.equal(toAppError(null).status, 500);
  const serverSide = toAppError({ status: 500, expose: true, message: 'db host 10.0.0.5' });
  assert.deepEqual([serverSide.status, serverSide.code, serverSide.message], [500, 'INTERNAL', 'Something went wrong']);
  const notExposed = toAppError({ status: 400, message: 'raw parser detail' });          // no expose: true
  assert.deepEqual([notExposed.status, notExposed.message], [500, 'Something went wrong']);
});

test('the repository never stores undefined optional properties', async () => {
  const { createMemoryProductRepository } = await import('../src/products/repository.ts');
  const repo = createMemoryProductRepository();
  // The input type allows tags: undefined (from Zod's .optional()); a Product must not have the key at all.
  const saved = await repo.insert({ name: 'Pen', price: cents(100), category: 'books', tags: undefined });
  assert.equal(Object.hasOwn(saved, 'tags'), false);
});
