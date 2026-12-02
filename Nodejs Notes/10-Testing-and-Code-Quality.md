# Chapter 10 — Testing and Code Quality

> **Goal:** write tests that catch real bugs and survive refactoring, choose between Node's test runner, Jest and Vitest, measure
> test quality honestly (coverage and mutation testing), debug failures, and keep a codebase clean with linting, formatting and
> dependency hygiene.
>
> **Prerequisites:** [Chapter 5](05-Express-and-API-Development.md) (the Express app structure). Every earlier chapter's examples
> came with tests; this chapter explains the techniques behind them.
>
> **Code:** [examples/10-testing/](examples/10-testing/), with Vitest 5.1.1, Jest 30.5.2, Supertest 7.3.2, ESLint 10.15.0, Prettier
> 3.10.1, Stryker 10.1.1 and knip 6.48.0 pinned. `sh run-all.sh` runs every suite and check. Outputs are from Node 26.14; every
> result is identical on Node 24.

---

## Table of contents

- [10.1 Why test, and what kinds of tests](#101-why-test-and-what-kinds-of-tests)
- [10.2 Unit testing](#102-unit-testing)
- [10.3 Mocking and stubbing](#103-mocking-and-stubbing)
- [10.4 Integration testing](#104-integration-testing)
- [10.5 API testing with Supertest](#105-api-testing-with-supertest)
- [10.6 Jest, Vitest and node:test](#106-jest-vitest-and-nodetest)
- [10.7 Test coverage](#107-test-coverage)
- [10.8 Mutation testing: are the tests any good?](#108-mutation-testing-are-the-tests-any-good)
- [10.9 Error handling and debugging](#109-error-handling-and-debugging)
- [10.10 ESLint and Prettier](#1010-eslint-and-prettier)
- [10.11 Clean code and SOLID principles](#1011-clean-code-and-solid-principles)
- [10.12 Dependency management](#1012-dependency-management)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 10.1 Why test, and what kinds of tests

### Introduction

An automated test runs part of your program and checks the result. Its real value is not "proving the code works" today; it is
letting you **change** the code tomorrow and find out within seconds whether you broke something.

### Why it matters

Every chapter of this handbook found bugs through tests, often in code that looked correct: a broken keep-alive connection after a
rejected upload (chapter 1), sorting by a field that did not exist (chapter 5), timestamps losing microseconds (chapter 7), a server that
never finished shutting down (chapter 9). None of them would have been found by reading the code.

### Kinds of tests

```text
┌─────────────┬───────────────────┬──────────────┬───────────────────┐
│ Kind        │ Tests             │ Speed        │ Example here      │
╞═════════════╪═══════════════════╪══════════════╪═══════════════════╡
│ Unit        │ One function or   │ Milliseconds │ Cart pricing      │
│             │ module,           │              │ rules             │
│             │ dependencies      │              │                   │
│             │ replaced          │              │                   │
├─────────────┼───────────────────┼──────────────┼───────────────────┤
│ Integration │ Your code with a  │ Tens of ms   │ Repository        │
│             │ real dependency   │ to seconds   │ against           │
│             │                   │              │ PostgreSQL;       │
│             │                   │              │ client against an │
│             │                   │              │ HTTP server       │
├─────────────┼───────────────────┼──────────────┼───────────────────┤
│ API         │ The whole app     │ Milliseconds │ POST /orders with │
│ (component) │ through HTTP,     │ to seconds   │ Supertest         │
│             │ external services │              │                   │
│             │ faked             │              │                   │
├─────────────┼───────────────────┼──────────────┼───────────────────┤
│ End-to-end  │ The deployed      │ Seconds to   │ Browser or API    │
│             │ system, like a    │ minutes      │ tests against     │
│             │ user              │              │ staging           │
├─────────────┼───────────────────┼──────────────┼───────────────────┤
│ Contract    │ Two services      │ Fast         │ Chapter 7's       │
│             │ agree on a        │              │ repository        │
│             │ request and       │              │ contract; Pact    │
│             │ response format   │              │ between services  │
└─────────────┴───────────────────┴──────────────┴───────────────────┘
```

```mermaid
flowchart TB
    e2e["End-to-end: a few critical journeys"] --> api["API and integration: most behaviour, real HTTP, real database"]
    api --> unit["Unit: pure logic, edge cases, many and fast"]
```

The classic **test pyramid** says: many unit tests, fewer integration tests, very few end-to-end tests. For typical Node APIs, which are
mostly glue between HTTP and a database, many teams get more value from a "trophy" shape: **API and integration tests carry most of the
weight**, unit tests cover pure logic with many cases, and end-to-end tests cover a handful of journeys such as checkout.

### What a good test is

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Property          │ Meaning                                        │
╞═══════════════════╪════════════════════════════════════════════════╡
│ Fast              │ Runs in milliseconds; whole suite in seconds   │
│                   │ or minutes                                     │
├───────────────────┼────────────────────────────────────────────────┤
│ Isolated          │ Passes or fails alone, in any order            │
├───────────────────┼────────────────────────────────────────────────┤
│ Deterministic     │ Same result every run: no real clock, network  │
│                   │ or randomness                                  │
├───────────────────┼────────────────────────────────────────────────┤
│ Readable          │ The name says what behaviour is expected; the  │
│                   │ body shows the case                            │
├───────────────────┼────────────────────────────────────────────────┤
│ Behaviour-focused │ Tests what the code does, not how; survives    │
│                   │ refactoring                                    │
├───────────────────┼────────────────────────────────────────────────┤
│ Fails for the     │ Breaks when the behaviour breaks (see mutation │
│ right reason      │ testing)                                       │
└───────────────────┴────────────────────────────────────────────────┘
```

---

## 10.2 Unit testing

### Introduction

A **unit test** checks one unit of logic (usually a function or a module) without the network, the file system or a database. **Pure
functions**, which depend only on their arguments, are the easiest to unit-test, which is a good reason to put business rules in them.

### Code example: the code under test

```js
// file: src/pricing/cart.js
// Pure functions: the easiest code to test. Money is integer cents throughout.

export class PricingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PricingError';
    this.code = code;
  }
}

export function subtotal(items) {
  if (!Array.isArray(items) || items.length === 0) throw new PricingError('EMPTY_CART', 'The cart is empty');
  return items.reduce((sum, { priceInCents, quantity }) => {
    if (!Number.isInteger(priceInCents) || priceInCents < 0) throw new PricingError('INVALID_PRICE', 'Invalid price');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99)
      throw new PricingError('INVALID_QUANTITY', 'Quantity must be 1 to 99');
    return sum + priceInCents * quantity;
  }, 0);
}

// A coupon: { code, type: 'percent' | 'fixed', value, minSubtotal?, expiresAt? }
export function discountFor(coupon, amount, now) {
  if (!coupon) return 0;
  if (coupon.expiresAt && now >= new Date(coupon.expiresAt))
    throw new PricingError('COUPON_EXPIRED', `Coupon ${coupon.code} has expired`);
  if (coupon.minSubtotal && amount < coupon.minSubtotal) return 0;
  const raw = coupon.type === 'percent' ? Math.round((amount * coupon.value) / 100) : coupon.value;
  return Math.min(raw, amount); // a discount never makes the total negative
}

// Tax is charged on the discounted amount, rounded half up to the cent.
export function calculateTotals(items, { coupon, taxRatePercent = 18, now = new Date() } = {}) {
  const sub = subtotal(items);
  const discount = discountFor(coupon, sub, now);
  const taxable = sub - discount;
  const tax = Math.round((taxable * taxRatePercent) / 100);
  return { subtotal: sub, discount, tax, total: taxable + tax };
}
```

### Code example: the tests

```js
// file: test/node/cart.test.js
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { calculateTotals, discountFor, subtotal, PricingError } from '../../src/pricing/cart.js';

const item = (priceInCents, quantity = 1) => ({ priceInCents, quantity });

describe('subtotal', () => {
  test('adds price times quantity', () => {
    assert.equal(subtotal([item(4999, 2), item(1999)]), 11997);
  });
  // Table-driven: one test body, many cases.
  for (const [label, items, code] of [
    ['empty cart', [], 'EMPTY_CART'],
    ['not an array', null, 'EMPTY_CART'],
    ['negative price', [item(-1)], 'INVALID_PRICE'],
    ['fractional price', [item(10.5)], 'INVALID_PRICE'],
    ['zero quantity', [item(100, 0)], 'INVALID_QUANTITY'],
    ['quantity 100', [item(100, 100)], 'INVALID_QUANTITY'],
  ]) {
    test(`rejects ${label}`, () => {
      assert.throws(
        () => subtotal(items),
        (err) => err instanceof PricingError && err.code === code,
      );
    });
  }
  test('accepts the boundary values 1 and 99', () => {
    assert.equal(subtotal([item(1, 1), item(1, 99)]), 100);
  });
  test('accepts a free item (price 0)', () => {
    assert.equal(subtotal([item(0), item(500)]), 500);
  });
});

describe('discountFor', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  test('percent coupons round to the nearest cent', () => {
    assert.equal(discountFor({ type: 'percent', value: 10 }, 1005, now), 101); // 100.5 -> 101
  });
  test('fixed coupons never exceed the amount', () => {
    assert.equal(discountFor({ type: 'fixed', value: 5000 }, 3000, now), 3000);
  });
  test('below the minimum subtotal there is no discount; at the minimum there is', () => {
    const coupon = { type: 'fixed', value: 500, minSubtotal: 10000 };
    assert.equal(discountFor(coupon, 9999, now), 0);
    assert.equal(discountFor(coupon, 10000, now), 500);
  });
  test('a coupon is valid until its expiry instant, and not at it', () => {
    const coupon = { code: 'DIWALI', type: 'fixed', value: 100, expiresAt: '2026-12-02T10:00:00Z' };
    assert.equal(discountFor(coupon, 1000, new Date('2026-12-02T09:59:59.999Z')), 100);
    assert.throws(() => discountFor(coupon, 1000, now), {
      code: 'COUPON_EXPIRED',
      message: 'Coupon DIWALI has expired',
    });
  });
  test('no coupon, no discount', () => assert.equal(discountFor(null, 1000, now), 0));
});

describe('calculateTotals', () => {
  test('tax applies to the discounted amount', () => {
    const totals = calculateTotals([item(10000)], { coupon: { type: 'percent', value: 10 }, taxRatePercent: 18 });
    assert.deepEqual(totals, { subtotal: 10000, discount: 1000, tax: 1620, total: 10620 });
  });
  test('tax rounds half up', () => {
    assert.equal(calculateTotals([item(25)], { taxRatePercent: 18 }).tax, 5); // 4.5 -> 5
  });
  test('the default tax rate is 18%', () => {
    assert.equal(calculateTotals([item(100)]).tax, 18);
  });
});
```

Techniques used:

- **Arrange, act, assert**: build the input, call the function, check the result. One behaviour per test.
- **Table-driven tests**: one test body, many cases. Adding a case is one line.
- **Boundaries**: quantity 1 and 99 are accepted, 0 and 100 rejected; the minimum subtotal at 9999 and 10000; the coupon one millisecond
  before expiry and exactly at it. Bugs live at boundaries (`<` versus `<=`).
- **Rounding** is tested explicitly: 100.5 becomes 101, 4.5 becomes 5. Money bugs are rounding bugs.
- **Error paths** are tested as carefully as success: each invalid input has its own error code, and the test checks the code, not just
  "it threw".
- **Time is a parameter** (`now`), so tests never depend on today's date.

```text
$ npm test
ℹ tests 30
ℹ pass 30
ℹ fail 0
```

### Naming

A test name is a specification: `'a coupon is valid until its expiry instant, and not at it'` tells the reader the rule. `'test discount 3'`
tells nothing. When a test fails in CI, its name is the first thing anyone reads.

---

## 10.3 Mocking and stubbing

### Introduction

**Test doubles** replace a real dependency in a test. The words are often mixed up:

```text
┌────────┬───────────────────────────┬───────────────────────────────┐
│ Double │ What it does              │ Example                       │
╞════════╪═══════════════════════════╪═══════════════════════════════╡
│ Dummy  │ Fills a parameter, never  │ coupons: {} when no coupon is │
│        │ used                      │ used                          │
├────────┼───────────────────────────┼───────────────────────────────┤
│ Stub   │ Returns canned answers    │ find: async () => null        │
├────────┼───────────────────────────┼───────────────────────────────┤
│ Spy    │ Records calls (and may    │ mock.fn() checking it was     │
│        │ pass through)             │ called with the idempotency   │
│        │                           │ key                           │
├────────┼───────────────────────────┼───────────────────────────────┤
│ Mock   │ A spy with expectations,  │ "charge must be called        │
│        │ verified at the end       │ exactly once"                 │
├────────┼───────────────────────────┼───────────────────────────────┤
│ Fake   │ A small working           │ createMemoryOrders(): a Map   │
│        │ implementation            │ instead of PostgreSQL         │
└────────┴───────────────────────────┴───────────────────────────────┘
```

### Why it matters

Doubles make tests fast and deterministic, and let you create situations that are hard to produce for real: a declined card, a database
that fails right after the payment succeeded.

### Dependency injection first, module mocking second

The checkout service receives every dependency as a parameter:

```js
// file: src/checkout/checkout.service.js
import { calculateTotals } from '../pricing/cart.js';

export class CheckoutError extends Error {
  constructor(status, code, message, { cause } = {}) {
    super(message, { cause });
    this.name = 'CheckoutError';
    this.status = status;
    this.code = code;
  }
}

// Every dependency is a parameter: tests pass fakes, production passes real ones (chapter 13: dependency injection).
export function createCheckoutService({
  orders,
  payments,
  coupons,
  clock = () => new Date(),
  newId = () => crypto.randomUUID(),
  log = () => {},
}) {
  return {
    async placeOrder({ userId, items, couponCode }) {
      const coupon = couponCode ? await coupons.find(couponCode) : null;
      if (couponCode && !coupon) throw new CheckoutError(422, 'UNKNOWN_COUPON', `Unknown coupon ${couponCode}`);
      const totals = calculateTotals(items, { coupon, now: clock() });
      const orderId = newId();

      const charge = await payments.charge({ amountInCents: totals.total, idempotencyKey: `order-${orderId}` });
      if (charge.status === 'declined') throw new CheckoutError(402, 'PAYMENT_DECLINED', 'The payment was declined');

      try {
        return await orders.save({
          id: orderId,
          userId,
          items,
          ...totals,
          paymentId: charge.id,
          createdAt: clock().toISOString(),
        });
      } catch (err) {
        // The customer was charged but the order was not saved: give the money back (a compensating action, 8.10).
        log({ msg: 'order save failed, refunding', orderId, err: err.message });
        await payments.refund({ paymentId: charge.id, idempotencyKey: `refund-${orderId}` });
        throw new CheckoutError(503, 'ORDER_NOT_SAVED', 'The order could not be saved; the payment was refunded', {
          cause: err,
        });
      }
    },
    getOrder: (id) => orders.findById(id),
  };
}
```

That makes tests straightforward: pass fakes and spies. No library magic is needed.

```js
// file: test/node/checkout.service.test.js
import assert from 'node:assert/strict';
import { beforeEach, describe, mock, test } from 'node:test';
import { createCheckoutService } from '../../src/checkout/checkout.service.js';
import { createMemoryOrders } from '../../src/checkout/orders.repository.js';

// Fakes: small working implementations. Spies (mock.fn) record how they were called.
let payments, orders, coupons, service;
beforeEach(() => {
  payments = {
    charge: mock.fn(async () => ({ status: 'succeeded', id: 'ch_1' })),
    refund: mock.fn(async () => ({ status: 'succeeded', id: 're_1' })),
  };
  orders = createMemoryOrders();
  coupons = { find: async (code) => ({ SAVE10: { code, type: 'percent', value: 10 } })[code] ?? null };
  service = createCheckoutService({
    orders,
    payments,
    coupons,
    clock: () => new Date('2026-12-02T10:00:00Z'), // a fixed clock: the same result every run
    newId: () => 'order-1',
  });
});
const items = [{ priceInCents: 10000, quantity: 1 }];

describe('placeOrder', () => {
  test('charges the total once, with an idempotency key, and saves the order', async () => {
    const order = await service.placeOrder({ userId: 'u1', items, couponCode: 'SAVE10' });
    assert.equal(order.total, 10620);
    assert.equal(payments.charge.mock.callCount(), 1);
    assert.deepEqual(payments.charge.mock.calls[0].arguments, [
      { amountInCents: 10620, idempotencyKey: 'order-order-1' },
    ]);
    assert.deepEqual(await service.getOrder('order-1'), order);
    assert.equal(order.createdAt, '2026-12-02T10:00:00.000Z');
  });

  test('a declined payment is a 402 and nothing is saved', async () => {
    payments.charge.mock.mockImplementation(async () => ({ status: 'declined', id: null }));
    await assert.rejects(service.placeOrder({ userId: 'u1', items }), { status: 402, code: 'PAYMENT_DECLINED' });
    assert.equal(await service.getOrder('order-1'), null);
  });

  test('an unknown coupon or an invalid cart is rejected before any charge', async () => {
    await assert.rejects(service.placeOrder({ userId: 'u1', items, couponCode: 'NOPE' }), { code: 'UNKNOWN_COUPON' });
    await assert.rejects(service.placeOrder({ userId: 'u1', items: [] }), { code: 'EMPTY_CART' });
    assert.equal(payments.charge.mock.callCount(), 0);
  });

  test('if saving fails after charging, the payment is refunded (compensation)', async () => {
    orders.save = async () => {
      throw new Error('database unavailable');
    };
    const log = mock.fn();
    service = createCheckoutService({ orders, payments, coupons, newId: () => 'order-2', log });
    await assert.rejects(
      service.placeOrder({ userId: 'u1', items }),
      (err) => err.code === 'ORDER_NOT_SAVED' && err.cause.message === 'database unavailable',
    );
    assert.deepEqual(payments.refund.mock.calls[0].arguments, [
      { paymentId: 'ch_1', idempotencyKey: 'refund-order-2' },
    ]);
    assert.equal(log.mock.callCount(), 1);
  });

  test('a payment provider error propagates, and nothing is saved', async () => {
    payments.charge.mock.mockImplementationOnce(async () => {
      throw new Error('provider returned 500');
    });
    await assert.rejects(service.placeOrder({ userId: 'u1', items }), /provider returned 500/);
    assert.equal(await service.getOrder('order-1'), null);
    assert.equal(payments.refund.mock.callCount(), 0);
  });
});

describe('time-dependent behaviour with mock timers', () => {
  test('Date can be frozen without injecting a clock', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T23:59:59.999Z') });
    const expiring = { code: 'NYE', type: 'fixed', value: 100, expiresAt: '2027-01-01T00:00:00Z' };
    const svc = createCheckoutService({ orders, payments, coupons: { find: async () => expiring } });
    assert.equal((await svc.placeOrder({ userId: 'u1', items, couponCode: 'NYE' })).discount, 100);
    t.mock.timers.tick(1); // one millisecond later
    await assert.rejects(svc.placeOrder({ userId: 'u1', items, couponCode: 'NYE' }), { code: 'COUPON_EXPIRED' });
  });
});
```

What these tests check:

- **The payment is charged once, with the exact amount and an idempotency key** ([section 8.12](08-Advanced-Backend-Concepts.md#812-idempotency)).
  `mock.calls[0].arguments` shows what was passed.
- **Nothing is charged when the input is invalid**: `callCount()` is 0.
- **The compensation path**: the order cannot be saved after a successful charge, so a refund is requested with its own idempotency key,
  and the original error is kept as `cause`. This path is almost impossible to test against real systems, and it is exactly where money
  gets lost.
- **A fixed clock and a fixed id generator** make the output identical on every run.
- **`t.mock.timers`** freezes `Date` for code that calls `new Date()` itself, and `tick(1)` moves one millisecond past the expiry.

### Module mocking

When code **imports** its dependency instead of receiving it, you must replace the module. Each runner does it differently (see
[section 10.6](#106-jest-vitest-and-nodetest)): Vitest `vi.mock`, Jest `jest.unstable_mockModule` for ES modules, Node's
`mock.module` behind `--experimental-test-module-mocks`.

```js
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
```

### When not to mock

```text
┌─────────────────────────────┬──────────────────────────────────────┐
│ Mock it                     │ Do not mock it                       │
╞═════════════════════════════╪══════════════════════════════════════╡
│ External services you do    │ Your own pure functions              │
│ not control (payment,       │                                      │
│ email)                      │                                      │
├─────────────────────────────┼──────────────────────────────────────┤
│ Time, randomness, ids       │ The code under test itself           │
├─────────────────────────────┼──────────────────────────────────────┤
│ Failures that are hard to   │ Your database, when a real one is    │
│ cause for real              │ fast enough to use                   │
├─────────────────────────────┼──────────────────────────────────────┤
│ Slow things in unit tests   │ Everything: a test of mocks proves   │
│                             │ only that the mocks agree with each  │
│                             │ other                                │
└─────────────────────────────┴──────────────────────────────────────┘
```

The danger of over-mocking: a test that replaces the database with a stub returning `{ id: 1 }` keeps passing after someone breaks the SQL.
The repository needs an **integration test** against a real database ([section 10.4](#104-integration-testing)). Mock at the **edges** of
your system, not between your own modules.

---

## 10.4 Integration testing

### Introduction

An **integration test** checks your code together with a real dependency: a database, an HTTP server, a queue.

### Testing an HTTP client against a fake server

Instead of mocking `fetch`, start a small HTTP server in the test and point the client at it. The test then checks the **real request**:
method, path, headers, body, and how real status codes and timeouts are handled.

```js
// file: src/checkout/payment-client.js
// HTTP client for the payment provider. Tested against a small fake server, not by mocking fetch.
export function createPaymentClient(baseUrl, { apiKey, timeoutMs = 3000 } = {}) {
  async function post(path, body, idempotencyKey) {
    const res = await fetch(new URL(path, baseUrl), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 402) return { status: 'declined', id: data?.id ?? null };
    if (!res.ok) throw Object.assign(new Error(`payment provider returned ${res.status}`), { status: res.status });
    return { status: 'succeeded', id: data.id };
  }
  return {
    charge: ({ amountInCents, idempotencyKey }) =>
      post('/v1/charges', { amount: amountInCents, currency: 'inr' }, idempotencyKey),
    refund: ({ paymentId, idempotencyKey }) => post('/v1/refunds', { charge: paymentId }, idempotencyKey),
  };
}
```

```js
// file: test/node/payment-client.test.js
// Testing an HTTP client against a fake server checks the real request: URL, headers, body, status handling.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import http from 'node:http';
import { createPaymentClient } from '../../src/checkout/payment-client.js';

let server,
  client,
  received = [];
let respond = (req, res) => res.end(JSON.stringify({ id: 'ch_9' }));
before(async () => {
  server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    received.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(body) });
    respond(req, res);
  });
  await new Promise((r) => server.listen(0, r));
  client = createPaymentClient(`http://localhost:${server.address().port}`, { apiKey: 'sk_test', timeoutMs: 200 });
});
after(() => {
  server.closeAllConnections();
  server.close();
});

test('sends the amount, the API key and the idempotency key', async () => {
  received = [];
  assert.deepEqual(await client.charge({ amountInCents: 10620, idempotencyKey: 'order-1' }), {
    status: 'succeeded',
    id: 'ch_9',
  });
  const [r] = received;
  assert.equal(r.url, '/v1/charges');
  assert.equal(r.headers.authorization, 'Bearer sk_test');
  assert.equal(r.headers['idempotency-key'], 'order-1');
  assert.deepEqual(r.body, { amount: 10620, currency: 'inr' });
});

test('402 means declined, not an error', async () => {
  respond = (req, res) => res.writeHead(402).end(JSON.stringify({ id: 'ch_declined' }));
  assert.deepEqual(await client.charge({ amountInCents: 1, idempotencyKey: 'k' }), {
    status: 'declined',
    id: 'ch_declined',
  });
});

test('other failures throw with the status, even with a non-JSON body', async () => {
  respond = (req, res) => res.writeHead(500).end('<html>oops</html>');
  await assert.rejects(client.charge({ amountInCents: 1, idempotencyKey: 'k' }), { status: 500 });
});

test('a provider that hangs times out', async () => {
  respond = () => {};
  await assert.rejects(client.refund({ paymentId: 'ch_9', idempotencyKey: 'k' }), { name: 'TimeoutError' });
});
```

The fourth test points the client at a server that never answers, and checks the timeout really fires. A mocked `fetch` would have
returned instantly and never tested that.

### Testing a repository against a real database

```js
// file: test/integration/orders.pg.test.js
// Integration test against a real PostgreSQL. Each test runs inside a transaction that is rolled back:
// tests stay independent and fast, and the database is left clean.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import pg from 'pg';
import { createPgOrders } from '../../src/checkout/orders.repository.js';

let pool, client, orders, admin, dbName;
before(async () => {
  // A database of its own. The first version used CREATE TABLE IF NOT EXISTS in the shared development database,
  // found an older "orders" table with other columns, kept it silently, and failed with confusing type errors.
  dbName = `test_orders_${process.pid}`;
  admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${dbName}`;
  pool = new pg.Pool({ connectionString: url.href, max: 2 });
  await pool.query(`CREATE TABLE orders (
    id text PRIMARY KEY, user_id text NOT NULL, total integer NOT NULL CHECK (total >= 0),
    payment_id text NOT NULL UNIQUE, created_at timestamptz(3) NOT NULL)`);
});
beforeEach(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
  orders = createPgOrders(client); // the repository uses this transaction's client
});
afterEach(async () => {
  await client.query('ROLLBACK');
  client.release();
});
after(async () => {
  await pool.end();
  await admin.query(`DROP DATABASE ${dbName} WITH (FORCE)`);
  await admin.end();
});

const order = (id, paymentId = `ch_${id}`) => ({
  id,
  userId: 'u1',
  total: 2360,
  paymentId,
  createdAt: '2026-12-02T10:00:00.000Z',
});

test('saves and reads back an order, with types converted', async () => {
  assert.deepEqual(await orders.save(order('o1')), {
    id: 'o1',
    userId: 'u1',
    total: 2360,
    paymentId: 'ch_o1',
    createdAt: '2026-12-02T10:00:00.000Z',
  });
  assert.equal((await orders.findById('o1')).total, 2360);
  assert.equal(await orders.findById('missing'), null);
});

test('the database enforces what the code assumes', async () => {
  await orders.save(order('o2', 'ch_same'));
  await assert.rejects(orders.save(order('o3', 'ch_same')), { code: '23505' }); // one order per payment
});

test('each test starts from a clean state: o1 from the first test is gone', async () => {
  assert.equal(await orders.findById('o1'), null);
});
```

- **A transaction per test, rolled back afterwards**: every test starts from the same clean state, without truncating tables, and runs fast.
  The third test proves it: the order saved by the first test is gone.
- **The repository receives the transaction's client** (dependency injection again), so everything it does is inside the transaction.
- **The unique constraint is tested**: the database enforces "one order per payment", and the test shows that the code relies on it.
- **A database of its own.** The first version used `CREATE TABLE IF NOT EXISTS` in the shared development database. An `orders` table
  from chapter 7 already existed with **different columns**; `IF NOT EXISTS` silently kept it, and the test failed with
  `invalid input syntax for type bigint: "o1"`. Tests need a known, isolated schema.

```text
$ npm run test:integration
ℹ tests 3
ℹ pass 3
ℹ fail 0
```

The rollback technique cannot test code that commits its own transactions (such as `withTransaction` from
[section 7.8](07-Database-Integration.md#78-transactions)). For those, create a fresh database per test file and drop it afterwards, as
chapter 7's tests do. **Testcontainers** starts a throwaway Docker container from the test itself, so no shared database is needed at all;
it suits CI well.

---

## 10.5 API testing with Supertest

### Introduction

**Supertest** sends HTTP requests to an Express app (or any `http` handler) without starting it on a port, and has a fluent way to check
status, headers and body.

### Code example

```js
// file: src/app.js
import express from 'express';
import { PricingError } from './pricing/cart.js';
import { CheckoutError } from './checkout/checkout.service.js';

export function createApp({ checkout }) {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.userId = req.get('x-user-id');
    next();
  }); // stands in for real authentication (chapter 6)

  app.post('/orders', async (req, res) => {
    if (!req.userId) return res.status(401).json({ error: { code: 'UNAUTHENTICATED' } });
    const order = await checkout.placeOrder({
      userId: req.userId,
      items: req.body.items,
      couponCode: req.body.couponCode,
    });
    res.status(201).location(`/orders/${order.id}`).json({ data: order });
  });
  app.get('/orders/:id', async (req, res) => {
    const order = await checkout.getOrder(req.params.id);
    if (!order || order.userId !== req.userId) return res.status(404).json({ error: { code: 'NOT_FOUND' } });
    res.json({ data: order });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof PricingError) return res.status(422).json({ error: { code: err.code, message: err.message } });
    if (err instanceof CheckoutError)
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'INVALID_JSON' } });
    res.status(500).json({ error: { code: 'INTERNAL' } });
  });
  return app;
}
```

```js
// file: test/api/orders.api.test.js
// API tests: the real Express app, real HTTP, fake dependencies at the edges. Supertest needs no open port.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createCheckoutService } from '../../src/checkout/checkout.service.js';
import { createMemoryOrders } from '../../src/checkout/orders.repository.js';

let app, chargeResult;
beforeEach(() => {
  chargeResult = { status: 'succeeded', id: 'ch_1' };
  let n = 0;
  const checkout = createCheckoutService({
    orders: createMemoryOrders(),
    payments: { charge: async () => chargeResult, refund: async () => ({}) },
    coupons: { find: async () => null },
    newId: () => `o${++n}`,
  });
  app = createApp({ checkout });
});
const body = { items: [{ priceInCents: 1000, quantity: 2 }] };

test('POST /orders creates an order: 201, Location, totals', async () => {
  const res = await request(app)
    .post('/orders')
    .set('x-user-id', 'u1')
    .send(body)
    .expect(201)
    .expect('content-type', /json/);
  assert.equal(res.headers.location, '/orders/o1');
  assert.deepEqual([res.body.data.subtotal, res.body.data.tax, res.body.data.total], [2000, 360, 2360]);
});

test('the order can be read back by its owner only', async () => {
  await request(app).post('/orders').set('x-user-id', 'u1').send(body).expect(201);
  await request(app).get('/orders/o1').set('x-user-id', 'u1').expect(200);
  await request(app).get('/orders/o1').set('x-user-id', 'u2').expect(404);
});

test('error cases map to the right status and code', async () => {
  await request(app).post('/orders').send(body).expect(401);
  await request(app)
    .post('/orders')
    .set('x-user-id', 'u1')
    .send({ items: [] })
    .expect(422, { error: { code: 'EMPTY_CART', message: 'The cart is empty' } });
  await request(app)
    .post('/orders')
    .set('x-user-id', 'u1')
    .send({ ...body, couponCode: 'X' })
    .expect(422);
  await request(app)
    .post('/orders')
    .set('x-user-id', 'u1')
    .set('content-type', 'application/json')
    .send('{"items":')
    .expect(400);
  chargeResult = { status: 'declined', id: null };
  await request(app).post('/orders').set('x-user-id', 'u1').send(body).expect(402);
});
```

- `request(app)` binds the app to a temporary port for that request only.
- `.expect(201)`, `.expect('content-type', /json/)` and `.expect(422, body)` check status, headers and the exact body.
- The **real** routes, middleware, JSON parsing and error handler run; only the payment provider and storage are faked.
- The error cases map each domain error to its HTTP status: 401, 422, 400 for broken JSON, 402 for a declined card.
- The ownership check is tested: another user's order is a 404 ([section 6.7](06-Authentication-and-Security.md#67-authorization-roles-and-ownership)).

Earlier chapters used `fetch` against `app.listen(0)` for the same purpose. Both work; Supertest is shorter, `fetch` needs no dependency.

---

## 10.6 Jest, Vitest and node:test

### Introduction

Three test runners dominate Node.js projects:

- **node:test**: built into Node since version 18, stable since 20. No dependency.
- **Jest**: the long-time standard, from Meta; large ecosystem.
- **Vitest**: Jest-compatible API, built on Vite; native ES modules and TypeScript.

### The same test in each

```js
// node:test
test('adds price times quantity', () => {
  assert.equal(subtotal([item(4999, 2), item(1999)]), 11997);
});

// Vitest and Jest
test('adds price times quantity', () => expect(subtotal([item(4999, 2), item(1999)])).toBe(11997));
```

The full suites are in [test/node](examples/10-testing/test/node/cart.test.js), [test/vitest](examples/10-testing/test/vitest/cart.test.js)
and [test/jest](examples/10-testing/test/jest/cart.test.js).

### ES modules in Jest

Jest still runs ES modules only through Node's experimental VM modules:

```json
"test:jest": "node --experimental-vm-modules node_modules/jest/bin/jest.js",
"jest": { "testMatch": ["**/test/jest/**/*.test.js"], "testPathIgnorePatterns": ["/node_modules/", "/.stryker-tmp/"], "transform": {} }
```

```text
(node:110) ExperimentalWarning: VM Modules is an experimental feature and might change at any time
PASS test/jest/cart.test.js
PASS test/jest/module-mock.test.js
Tests:       6 passed, 6 total
```

Module mocking with ES modules needs `jest.unstable_mockModule`, **before** a dynamic `await import()` of the code under test:

```js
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
```

Two real problems met while setting this up:

1. **`@jest/globals` was imported but not listed in package.json.** It worked only because Jest installs it. knip found it
   ([section 10.12](#1012-dependency-management)).
2. **Jest ran 12 tests instead of 6.** A Stryker run that had crashed left copies of the test files in `.stryker-tmp/`, and Jest's default
   `testMatch` found them. The fix is `testPathIgnorePatterns`, and deleting the leftover folder.

### Snapshot tests

Vitest wrote this inline snapshot into the test file on its first run:

```js
test('the result shape is stable', () => {
  expect(calculateTotals([item(999, 3)], { now })).toMatchInlineSnapshot(`
    {
      "discount": 0,
      "subtotal": 2997,
      "tax": 539,
      "total": 3536,
    }
  `);
});
```

Snapshots are useful for large, stable outputs (a serialized API response, generated HTML). Their weakness: when a snapshot changes,
reviewers tend to accept the new one without reading it. Prefer explicit assertions for business rules. In CI, snapshot runners refuse to
write new snapshots; review the diff when updating them locally. node:test has snapshots too (`t.assert.snapshot`, updated with
`--test-update-snapshots`).

### Comparison

```text
┌────────────┬─────────────────┬───────────────┬─────────────────────┐
│ Aspect     │ node:test       │ Vitest        │ Jest                │
╞════════════╪═════════════════╪═══════════════╪═════════════════════╡
│ Install    │ Built in        │ npm package   │ npm package         │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ ES modules │ Native          │ Native        │ Experimental flag   │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ TypeScript │ Type stripping  │ Built in      │ Needs ts-jest or    │
│            │ (1.6)           │               │ Babel               │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ Assertions │ node:assert     │ expect, same  │ expect              │
│            │                 │ API as Jest   │                     │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ Mocks      │ mock.fn,        │ vi.fn,        │ jest.fn, jest.mock  │
│            │ mock.method,    │ vi.mock, fake │                     │
│            │ mock.timers     │ timers        │                     │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ Module     │ Experimental    │ vi.mock       │ jest.               │
│ mocking    │ flag            │               │ unstable_mockModule │
│ (ESM)      │                 │               │                     │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ Coverage   │ Experimental    │ @vitest/      │ Built in            │
│            │ flag            │ coverage-v8   │                     │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ Watch mode │ --watch         │ Excellent     │ Good                │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ Ecosystem  │ Growing         │ Large         │ Largest             │
├────────────┼─────────────────┼───────────────┼─────────────────────┤
│ Choose for │ Libraries,      │ New projects, │ Existing Jest       │
│            │ small services, │ TS, frontend  │ codebases           │
│            │ no dependencies │ shared code   │                     │
└────────────┴─────────────────┴───────────────┴─────────────────────┘
```

**Recommendation:** for a new backend, **Vitest** or **node:test**. Keep Jest where it already works well; migrating a large suite rarely
pays off on its own.

---

## 10.7 Test coverage

### Introduction

**Code coverage** measures which lines, branches and functions ran during the tests. Node and Vitest both use V8's built-in coverage.

### Code example: coverage with a threshold

```json
"coverage": "node --test --experimental-test-coverage --test-coverage-include=\"src/**\" --test-coverage-lines=90 ..."
```

```text
$ npm run coverage
ℹ file                   | line % | branch % | funcs % | uncovered lines
ℹ src                    |        |          |         |
ℹ  app.js                |  96.67 |    93.33 |  100.00 | 27
ℹ  checkout              |        |          |         |
ℹ   checkout.service.js  | 100.00 |   100.00 |   85.71 |
ℹ   orders.repository.js |  43.48 |   100.00 |   75.00 | 11-23
ℹ   payment-client.js    | 100.00 |    90.91 |  100.00 |
ℹ  pricing               |        |          |         |
ℹ   cart.js              | 100.00 |   100.00 |  100.00 |
ℹ all files              |  89.78 |    97.33 |   92.31 |
ℹ Error: 89.78% line coverage does not meet threshold of 90%.
```

The command exits with code 1, which fails a CI pipeline. The uncovered lines 11-23 are the PostgreSQL repository, which only the
integration tests exercise. Coverage is per test run: either include the integration tests in the coverage run, or set thresholds per
directory. (Node's coverage is still behind `--experimental-test-coverage` in Node 24 and 26.)

### What coverage does not tell you

A deliberately weak test file ([test/weak/cart.weak.test.js](examples/10-testing/test/weak/cart.weak.test.js)) runs every line of `cart.js`
but checks almost nothing (`expect(totals.total).toBeGreaterThan(0)`):

```text
$ npx vitest run --config vitest.weak.config.js --coverage
File      | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
All files |     100 |      100 |     100 |     100 |
 cart.js  |     100 |      100 |     100 |     100 |
```

**100% on every measure.** Coverage shows which code was **executed**, not which behaviour was **checked**. It is good at finding untested
code (low coverage is a real warning) and bad at proving tests are good (high coverage proves little). Use it to find gaps, never as a
target to reach: teams that chase a coverage number write tests like this one.

---

## 10.8 Mutation testing: are the tests any good?

### Introduction

**Mutation testing** changes your code in small ways (a `<` into `<=`, a `+` into `-`, a condition into `true`) and runs the tests against
each change, called a **mutant**. If a test fails, the mutant is **killed**: the tests noticed. If all tests pass, it **survived**: that
change in behaviour would go unnoticed. **Stryker** does this for JavaScript.

This handbook used the idea by hand in every chapter since chapter 3, removing safeguards one at a time. Stryker does it systematically.

### Code example

```json
{
  "testRunner": "vitest",
  "vitest": { "configFile": "vitest.config.js" },
  "mutate": ["src/pricing/cart.js"],
  "coverageAnalysis": "perTest",
  "thresholds": { "high": 90, "low": 80, "break": 75 }
}
```

### Results: same coverage, different quality

```text
$ npx stryker run                          (the real tests)
File      |  total | covered | # killed | # timeout | # survived | # no cov | # errors |
All files |  92.65 |   92.65 |       63 |         0 |          5 |        0 |        0 |

$ npx stryker run stryker.weak.config.json (the weak tests, 100% coverage)
File      |  total | covered | # killed | # timeout | # survived | # no cov | # errors |
All files |  55.88 |   55.88 |       38 |         0 |         30 |        0 |        0 |
```

Both suites have 100% coverage of `cart.js`. The weak one lets **30 of 68** changes through, for example:

```text
[Survived] ConditionalExpression
-     const raw = coupon.type === 'percent' ? Math.round((amount * coupon.value) / 100) : coupon.value;
+     const raw = true ? Math.round((amount * coupon.value) / 100) : coupon.value;

[Survived] ArithmeticOperator
-     const raw = coupon.type === 'percent' ? Math.round((amount * coupon.value) / 100) : coupon.value;
+     const raw = coupon.type === 'percent' ? Math.round((amount / coupon.value) / 100) : coupon.value;
```

Fixed coupons treated as percentages, or a wrong formula: real pricing bugs that the weak tests would not notice.

### What the real tests missed

The first Stryker run on the **real** tests scored 91.18% with 6 survivors. Five changed only error-message text. One was a real gap:

```text
[Survived] EqualityOperator
-       if (!Number.isInteger(priceInCents) || priceInCents < 0) throw new PricingError('INVALID_PRICE', 'Invalid price');
+       if (!Number.isInteger(priceInCents) || priceInCents <= 0) throw new PricingError('INVALID_PRICE', 'Invalid price');
```

No test said whether a **free item** (price 0, a gift) is allowed. Changing the rule would have rejected every order with a free gift, and no
test would have failed. A test for it was added, plus one for the expired-coupon message, which customers see. The remaining 5 survivors
change error-message text that no caller depends on: accepted deliberately, which is why the target is not 100%.

### Using it in practice

- Mutation testing is **slow** (it runs the tests once per mutant). Run it on business-critical modules, nightly, or on changed files in pull
  requests (Stryker's `--incremental`).
- Read survivors as **questions**: "is this behaviour specified?" Sometimes the answer is a new test; sometimes the code is dead and can go;
  sometimes the mutant is equivalent and harmless.
- Stryker needs the `ps` command; the slim Node Docker images do not have it (`spawn ps ENOENT`). Install `procps` in CI images.

---

## 10.9 Error handling and debugging

### Testing error handling

Error paths deserve the same care as success paths, because they are where production surprises live:

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Check                │ Example from this chapter                   │
╞══════════════════════╪═════════════════════════════════════════════╡
│ The error type and   │ { code: 'COUPON_EXPIRED', message: 'Coupon  │
│ code, not just "it   │ DIWALI has expired' }                       │
│ throws"              │                                             │
├──────────────────────┼─────────────────────────────────────────────┤
│ Side effects did not │ No charge when the cart is invalid; no      │
│ happen               │ order saved after a decline                 │
├──────────────────────┼─────────────────────────────────────────────┤
│ Compensation         │ Refund requested when saving fails after    │
│ happened             │ payment                                     │
├──────────────────────┼─────────────────────────────────────────────┤
│ The cause is kept    │ err.cause.message === 'database             │
│                      │ unavailable'                                │
├──────────────────────┼─────────────────────────────────────────────┤
│ The HTTP mapping     │ 402 declined, 422 invalid, 400 broken JSON, │
│                      │ 500 unknown                                 │
├──────────────────────┼─────────────────────────────────────────────┤
│ Timeouts actually    │ The payment client against a hanging server │
│ fire                 │                                             │
└──────────────────────┴─────────────────────────────────────────────┘
```

### Reading a failure

Node's runner shows a structured diff:

```text
$ node --test failing.test.mjs
✖ totals with a 10% coupon (2.483218ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
  + actual - expected

    {
      discount: 1000,
      subtotal: 10000,
  +   tax: 1620,
  +   total: 10620
  -   tax: 1800,
  -   total: 10800
    }

      at TestContext.<anonymous> (file:///dbg/failing.test.mjs:6:10)
```

Here the expectation is wrong: tax is charged on the **discounted** amount (18% of 9000 = 1620). Before changing code to make a test pass,
decide which of the two is wrong.

### Flaky tests

A **flaky** test passes and fails without code changes. The usual causes:

```text
┌──────────────────────────┬─────────────────────────────────────────┐
│ Cause                    │ Fix                                     │
╞══════════════════════════╪═════════════════════════════════════════╡
│ Shared state between     │ Fresh state per test (beforeEach,       │
│ tests                    │ factories, transactions)                │
├──────────────────────────┼─────────────────────────────────────────┤
│ Test order dependence    │ Run in random order to expose it        │
├──────────────────────────┼─────────────────────────────────────────┤
│ Real time and dates      │ Inject a clock; mock timers             │
├──────────────────────────┼─────────────────────────────────────────┤
│ Real randomness          │ Inject the generator, or use a seed     │
├──────────────────────────┼─────────────────────────────────────────┤
│ Network or real services │ Fakes, or isolated containers           │
├──────────────────────────┼─────────────────────────────────────────┤
│ Waiting with sleep()     │ Wait for the event (once(), polling     │
│                          │ with a timeout)                         │
├──────────────────────────┼─────────────────────────────────────────┤
│ Parallel tests sharing a │ A database or schema per worker         │
│ database                 │                                         │
└──────────────────────────┴─────────────────────────────────────────┘
```

These tests share a module-level array:

```js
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
```

```text
$ node --test --test-randomize --test-random-seed=N test/flaky/cart-session.test.js
seed 1: pass 1, fail 2
seed 2: pass 3, fail 0
seed 3: pass 3, fail 0
seed 4: pass 3, fail 0
seed 5: pass 1, fail 2
seed 6: pass 1, fail 2
```

In file order they always pass; shuffled, half the seeds fail. `--test-randomize` prints its seed, so a failure can be reproduced exactly. The
fixed version ([cart-session-fixed.test.js](examples/10-testing/test/flaky/cart-session-fixed.test.js)) gives each test its own cart, and
passes with every seed.

### Debugging tools

```text
┌────────────────────────┬───────────────────────────────────────────┐
│ Need                   │ Command                                   │
╞════════════════════════╪═══════════════════════════════════════════╡
│ Run one test           │ node --test --test-name-pattern="tax"     │
│                        │ (Vitest: -t, Jest: -t)                    │
├────────────────────────┼───────────────────────────────────────────┤
│ Focus while editing    │ test.only + --test-only; never commit it  │
│                        │ (--test-forbid-only in CI)                │
├────────────────────────┼───────────────────────────────────────────┤
│ Step through code      │ node --inspect-brk --test file.test.js,   │
│                        │ then chrome://inspect or the VS Code      │
│                        │ debugger                                  │
├────────────────────────┼───────────────────────────────────────────┤
│ Re-run on change       │ node --test --watch, vitest (watch by     │
│                        │ default)                                  │
├────────────────────────┼───────────────────────────────────────────┤
│ Where a warning comes  │ --trace-warnings, --trace-deprecation     │
│ from                   │                                           │
├────────────────────────┼───────────────────────────────────────────┤
│ Where an uncaught      │ --trace-uncaught                          │
│ error was thrown       │                                           │
├────────────────────────┼───────────────────────────────────────────┤
│ Readable traces for    │ --enable-source-maps                      │
│ TypeScript             │                                           │
├────────────────────────┼───────────────────────────────────────────┤
│ Library internals      │ NODE_DEBUG=http,net (4.11)                │
├────────────────────────┼───────────────────────────────────────────┤
│ Reproduce a random     │ --test-random-seed=N                      │
│ order                  │                                           │
└────────────────────────┴───────────────────────────────────────────┘
```

```text
$ node --test --test-name-pattern="tax" test/node/cart.test.js
  ✔ tax applies to the discounted amount (1.117147ms)
  ✔ tax rounds half up (0.145065ms)
  ✔ the default tax rate is 18% (0.094638ms)
✔ calculateTotals (2.525124ms)
ℹ tests 3
ℹ pass 3
```

In VS Code, a **JavaScript Debug Terminal** attaches the debugger to any `node` command started in it, including test runs, without configuration.

---

## 10.10 ESLint and Prettier

### Introduction

- **ESLint** analyzes code without running it and reports likely bugs and risky patterns.
- **Prettier** formats code: spacing, line breaks, quotes. It makes no judgments about correctness.

Keep them separate: ESLint for bugs, Prettier for layout. Formatting rules in ESLint fight with Prettier.

### Code example: flat config

```js
// file: eslint.config.js
// ESLint 10 "flat config": an array of configuration objects, applied in order.
import js from '@eslint/js';
import n from 'eslint-plugin-n';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'coverage/', 'reports/', '.stryker-tmp/'] },
  js.configs.recommended, // rules that catch real bugs
  n.configs['flat/recommended-module'], // Node.js: deprecated APIs, missing imports, engines
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
    rules: {
      eqeqeq: ['error', 'always'],
      'no-await-in-loop': 'warn', // often unintentional sequential work (2.7)
      // Tried and removed: 'require-await' and 'no-promise-executor-return' reported 16 problems in correct code
      // (async fakes, `new Promise((r) => server.listen(0, r))`) and no real bug. A rule must earn its place.
      'no-return-assign': 'error',
      'no-self-compare': 'error',
      'prefer-const': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'n/no-sync': 'warn', // *Sync calls block the event loop (3.5)
      'n/no-process-exit': 'off', // our server decides how to exit (9.10)
      'n/no-unpublished-import': 'off', // tests import devDependencies
    },
  },
];
```

### What ESLint catches

```js
// file: bad/lint-me.js
// Code with bugs that ESLint finds without running it. `npm run lint` fails on purpose because of this file;
// `npx eslint src test` lints the rest.
import { readFileSync } from 'node:fs';

export async function loadPrices(ids, db) {
  let total = 0;
  const unused = 'debug';
  for (const id of ids) {
    const row = await db.query('SELECT price FROM products WHERE id = $1', [id]);
    if (row.price == '0') continue;
    total += row.price;
  }
  if (total === NaN) return 0;
  return total;
}

export function readConfig() {
  const config = { port: 3000, port: 4000 };
  const raw = readFileSync('/etc/shop.json', 'utf8');
  return { ...config, ...JSON.parse(raw) };
}

export function legacyBuffer(text) {
  return new Buffer(text);
}

export function compare(a) {
  if (a.status = 'paid') return true;
  return a === a;
}

export function unreachable() {
  return 1;
  console.log('never');
}

export const isAdmin = (user) => user.role = 'admin';
```

Output (the long message on line 25 is wrapped here):

```text
$ npx eslint bad/lint-me.js
   8:9   error    'unused' is assigned a value but never used                       no-unused-vars
  10:17  warning  Unexpected `await` inside a loop                                  no-await-in-loop
  11:19  error    Expected '===' and instead saw '=='                               eqeqeq
  14:7   error    Use the isNaN function to compare with NaN                        use-isnan
  19:32  error    Duplicate key 'port'                                              no-dupe-keys
  20:15  warning  Unexpected sync method: 'readFileSync'                            n/no-sync
  25:10  error    'new Buffer()' was deprecated since v6.0.0. Use 'Buffer.alloc()'  n/no-deprecated-api
                  or 'Buffer.from()' instead
  29:7   error    Expected a conditional expression and instead saw an assignment   no-cond-assign
  29:7   error    Unexpected constant condition                                     no-constant-condition
  30:10  error    Comparing to itself is potentially pointless                      no-self-compare
  35:3   error    Unreachable code                                                  no-unreachable
  38:24  error    Arrow function should not return assignment                       no-return-assign

✖ 12 problems (10 errors, 2 warnings)
```

`total === NaN` is always false, `{ port: 3000, port: 4000 }` silently keeps 4000, `if (a.status = 'paid')` assigns instead of compares,
and `user.role = 'admin'` in a function meant to **check** the role makes everyone an admin. Each is a real bug that runs without errors.

### Choosing rules

**A rule must earn its place.** Two rules in the first version of this config, `require-await` and `no-promise-executor-return`, reported
**16 problems in correct code** (fake repositories that are `async` without awaiting, and the standard
`new Promise((r) => server.listen(0, r))`) and caught no bug. They were removed. Noisy rules teach developers to ignore or disable warnings,
which hides the useful ones.

The most valuable rule for async code, `no-floating-promises` (a promise neither awaited nor handled, [section 2.7](02-JavaScript-for-NodeJS.md#27-asyncawait)),
needs type information: it comes from **typescript-eslint** (chapter 11).

### Prettier

```text
$ npx prettier --check src bad/format-me.js
[warn] src/app.js
[warn] src/checkout/checkout.service.js
...
[warn] Code style issues found in 6 files. Run Prettier with --write to fix.
```

The first check flagged this chapter's own source files, written by hand. After `prettier --write`, they follow one style, and code reviews
stop discussing commas. Run `prettier --check` in CI, `--write` in the editor on save.

### Where to run them

```text
┌───────────────────┬────────────────────────────────────────────────┐
│ Where             │ What                                           │
╞═══════════════════╪════════════════════════════════════════════════╡
│ Editor            │ ESLint and Prettier on save: instant feedback  │
├───────────────────┼────────────────────────────────────────────────┤
│ Pre-commit hook   │ Only changed files: fast                       │
│ (husky +          │                                                │
│ lint-staged)      │                                                │
├───────────────────┼────────────────────────────────────────────────┤
│ CI                │ eslint . and prettier --check .: the rule      │
│                   │ everyone must pass                             │
└───────────────────┴────────────────────────────────────────────────┘
```

---

## 10.11 Clean code and SOLID principles

### Introduction

**Clean code** is code that the next person can understand and change safely. **SOLID** is a set of five object-oriented design principles
that also apply to Node modules and functions. [Chapter 13](13-Backend-Architecture-and-Design-Patterns.md) covers design patterns; this section shows how the principles show up in testable
code.

```text
┌────────────────┬──────────────────┬────────────────────────────────┐
│ Principle      │ Meaning          │ In this chapter's code         │
╞════════════════╪══════════════════╪════════════════════════════════╡
│ S: Single      │ One reason to    │ cart.js prices;                │
│ responsibility │ change per       │ checkout.service.js            │
│                │ module           │ orchestrates;                  │
│                │                  │ payment-client.js talks HTTP   │
├────────────────┼──────────────────┼────────────────────────────────┤
│ O: Open/closed │ Add behaviour    │ A new coupon type = one new    │
│                │ without editing  │ branch or strategy (13),       │
│                │ working code     │ callers unchanged              │
├────────────────┼──────────────────┼────────────────────────────────┤
│ L: Liskov      │ Implementations  │ createMemoryOrders and         │
│ substitution   │ are              │ createPgOrders: same methods,  │
│                │ interchangeable  │ same results (7.11)            │
├────────────────┼──────────────────┼────────────────────────────────┤
│ I: Interface   │ Depend only on   │ The service needs              │
│ segregation    │ what you use     │ payments.charge and refund,    │
│                │                  │ not a whole SDK                │
├────────────────┼──────────────────┼────────────────────────────────┤
│ D: Dependency  │ Depend on        │ createCheckoutService({        │
│ inversion      │ abstractions,    │ orders, payments, coupons,     │
│                │ inject concretes │ clock })                       │
└────────────────┴──────────────────┴────────────────────────────────┘
```

### Testability as a design signal

When a test is hard to write, the code usually has a design problem:

```text
┌────────────────────────┬──────────────────────┬────────────────────┐
│ Testing pain           │ Design problem       │ Fix                │
╞════════════════════════╪══════════════════════╪════════════════════╡
│ Must mock five modules │ Too many             │ Split it           │
│                        │ responsibilities     │                    │
├────────────────────────┼──────────────────────┼────────────────────┤
│ Depends on the current │ Hidden dependency    │ Inject a clock     │
│ time                   │                      │                    │
├────────────────────────┼──────────────────────┼────────────────────┤
│ Needs a real network   │ I/O mixed with logic │ Pure function +    │
│ for a unit test        │                      │ thin I/O layer     │
├────────────────────────┼──────────────────────┼────────────────────┤
│ Requires a specific    │ Hidden shared state  │ Explicit state,    │
│ test order             │                      │ passed in          │
├────────────────────────┼──────────────────────┼────────────────────┤
│ Setup is 50 lines      │ Too many             │ Smaller units,     │
│                        │ collaborators, or    │ builders for test  │
│                        │ wrong boundary       │ data               │
└────────────────────────┴──────────────────────┴────────────────────┘
```

### Small habits that matter

- **Names that say what, not how**: `calculateTotals`, `placeOrder`, `discountFor`; not `processData`, `handle`, `doStuff`.
- **Functions that do one thing**, at one level of abstraction. `placeOrder` reads as the business steps: coupon, totals, charge, save,
  compensate.
- **No magic numbers**: `taxRatePercent = 18` as a named parameter, money as integer cents.
- **Fail early with clear errors**: invalid input throws a specific `PricingError` before any charge.
- **Comments explain why**, not what: `// a discount never makes the total negative`.
- **Delete dead code**: knip finds unused files and exports; version control remembers the rest.

---

## 10.12 Dependency management

### Introduction

[Section 1.9](01-NodeJS-Fundamentals.md#19-npm-npx-and-packagejson) covered package.json, semver, lock files and install scripts. This section is
about **keeping dependencies healthy over time**.

### Finding what is outdated

```text
$ npm outdated
Package              Current   Wanted   Latest  Location
@vitest/coverage-v8    5.1.1    5.1.1    5.1.2  node_modules/@vitest/coverage-v8
eslint               10.15.0  10.15.0  10.16.0  node_modules/eslint
eslint-plugin-n       18.5.0   18.5.0   18.6.0  node_modules/eslint-plugin-n
globals              17.14.0  17.14.0  17.15.0  node_modules/globals
knip                  6.48.0   6.48.0   6.50.0  node_modules/knip
vitest                 5.1.1    5.1.1    5.1.2  node_modules/vitest
```

These are deliberate: versions published in the last week were **not** installed, so that a compromised release has time to be noticed first
(the same policy as npm's `min-release-age`).

### A real audit, and how to judge it

```text
$ npm audit
glob  9.0.0 - 14.0.5
Severity: moderate
Glob: AbortSignal cancellation bypass allows post-timeout filesystem traversal
Glob : `ignore` patterns lack the braceExpandMax limit applied to `pattern`
fix available via `npm audit fix --force`
Will install jest@30.4.2, which is a breaking change
...

$ npm audit --omit=dev
found 0 vulnerabilities
```

How to read it:

1. **Production dependencies are clean.** The advisory is in `glob`, used by Jest, a development tool.
2. **Reachability:** the issues need attacker-controlled glob patterns or abort signals. Jest's patterns come from our own configuration.
   Not exploitable here.
3. **The suggested fix is a trap**: `--force` would install an **older** Jest (30.4.2). A patched `glob` exists (14.0.6), but Jest depends on
   `glob` 10 and 13; forcing 14 with `overrides` is a major-version change inside someone else's code.
4. **Decision:** record it, wait for a Jest release that updates `glob`, and keep production audits (`--omit=dev`) as the CI gate.

### Unused and missing dependencies

```text
$ npx knip
Unlisted dependencies (2)
@jest/globals  test/jest/cart.test.js:3:46
@jest/globals  test/jest/module-mock.test.js:3:36
```

knip found a **phantom dependency** ([section 1.9](01-NodeJS-Fundamentals.md#19-npm-npx-and-packagejson)): the tests import `@jest/globals`, which
was never declared. It worked only because Jest installs it. After adding it to `devDependencies` (and telling knip about the deliberately
bad example files in [knip.json](examples/10-testing/knip.json)), knip reports nothing. It also finds unused files, exports and
dependencies.

### A dependency policy

```text
┌───────────────────────┬────────────────────────────────────────────┐
│ Practice              │ How                                        │
╞═══════════════════════╪════════════════════════════════════════════╡
│ Automate update pull  │ Renovate or Dependabot, grouped (all       │
│ requests              │ ESLint packages together), weekly          │
├───────────────────────┼────────────────────────────────────────────┤
│ Let new releases age  │ min-release-age in .npmrc; Renovate        │
│                       │ minimumReleaseAge                          │
├───────────────────────┼────────────────────────────────────────────┤
│ Update often, in      │ Patch and minor weekly; majors planned,    │
│ small steps           │ one at a time                              │
├───────────────────────┼────────────────────────────────────────────┤
│ CI decides            │ Tests, lint, audit --omit=dev on every     │
│                       │ update PR                                  │
├───────────────────────┼────────────────────────────────────────────┤
│ Review new            │ Maintenance, downloads, install scripts,   │
│ dependencies          │ license, size; can a built-in do it? (1.9) │
├───────────────────────┼────────────────────────────────────────────┤
│ Remove what is unused │ knip in CI                                 │
├───────────────────────┼────────────────────────────────────────────┤
│ Know why something is │ npm explain <package>                      │
│ installed             │                                            │
└───────────────────────┴────────────────────────────────────────────┘
```

```text
$ npm explain debug
debug@4.4.3
node_modules/debug
  debug@"^4.4.3" from body-parser@2.4.0
    body-parser@"^2.3.0" from express@5.3.0
      express@"5.3.0" from the root project
  debug@"^4.3.2" from eslint@10.15.0
  ...
```

---

## Best practices

1. **Test behaviour, not implementation**: inputs and outputs, effects at the edges.
2. **Make business logic pure** and test it with many table-driven cases, especially boundaries and rounding.
3. **Inject dependencies** (including clock and ids); use fakes and spies at the edges, not between your own modules.
4. **Test error and compensation paths** as carefully as success.
5. **Integration-test what you would otherwise mock**: repositories against a real database, clients against a real HTTP server.
6. **Isolate tests**: fresh state, a database per suite or a transaction per test, random order in CI.
7. **Use API tests** (Supertest) for routes, middleware and error mapping.
8. **Use coverage to find gaps**, never as a target; use mutation testing on critical code.
9. **Keep tests fast**; slow suites stop being run.
10. **ESLint for bugs, Prettier for layout**, both in CI; keep only rules that earn their place.
11. **Let SOLID follow from testability**: hard-to-test code is usually badly divided code.
12. **Update dependencies continuously**, let releases age, judge audit findings by reachability, remove unused packages.

---

## Common mistakes

```text
┌───────────────────────┬───────────────────┬────────────────────────┐
│ Mistake               │ Result            │ Fix                    │
╞═══════════════════════╪═══════════════════╪════════════════════════╡
│ Testing private       │ Tests break on    │ Test the public        │
│ implementation        │ every refactor    │ behaviour              │
│ details               │                   │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Asserting toBeDefined │ Tests pass while  │ Assert exact values    │
│ or "it threw"         │ behaviour breaks  │ and error codes        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Mocking your own      │ Tests prove       │ Mock only at the edges │
│ modules everywhere    │ nothing about     │                        │
│                       │ real wiring       │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Mocking the database  │ SQL bugs pass     │ Integration tests      │
│ for repository tests  │                   │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ new Date() and        │ Flaky tests       │ Inject clock and       │
│ Math.random() in      │                   │ randomness             │
│ logic                 │                   │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Shared mutable state  │ Order-dependent   │ Fresh state per test;  │
│ between tests         │ failures          │ --test-randomize       │
├───────────────────────┼───────────────────┼────────────────────────┤
│ CREATE TABLE IF NOT   │ Wrong schema kept │ A test database of its │
│ EXISTS in shared      │ silently          │ own                    │
│ databases             │                   │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ sleep() to wait for   │ Slow and flaky    │ Wait for the event     │
│ async work            │                   │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Chasing a coverage    │ Weak tests with   │ Mutation testing,      │
│ percentage            │ 100% coverage     │ review                 │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Snapshots accepted    │ Bugs recorded as  │ Explicit assertions    │
│ without reading       │ expected output   │ for rules              │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Committing test.only  │ Most tests        │ --test-forbid-only in  │
│                       │ silently skipped  │ CI                     │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Jest finding copies   │ Duplicate or      │ testPathIgnorePatterns │
│ in temp folders       │ stale tests       │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Formatting rules in   │ Conflicts with    │ Separate tools         │
│ ESLint                │ Prettier          │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Noisy lint rules      │ Warnings ignored  │ Remove rules that do   │
│                       │                   │ not catch bugs         │
├───────────────────────┼───────────────────┼────────────────────────┤
│ npm audit fix --force │ Breaking changes, │ Judge reachability,    │
│                       │ even downgrades   │ update deliberately    │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Undeclared imports    │ Breaks when       │ knip; declare every    │
│                       │ another package   │ import                 │
│                       │ changes           │                        │
├───────────────────────┼───────────────────┼────────────────────────┤
│ Installing releases   │ Exposure to       │ Let them age           │
│ on day one            │ compromised       │                        │
│                       │ packages          │                        │
└───────────────────────┴───────────────────┴────────────────────────┘
```

---

## Key takeaways

- Tests exist so you can **change code safely**. Most of this handbook's bugs were found by tests.
- **Pure logic** gets many unit tests; **wiring** (routes, SQL, HTTP clients) gets API and integration tests against real things.
- **Dependency injection** makes doubles trivial; module mocking is the fallback.
- **node:test, Vitest and Jest** all work; Jest's ES module support still needs experimental flags.
- **Coverage measures execution, not checking**: weak tests reached 100% coverage and a 55.88% mutation score.
- **Mutation testing** turns surviving changes into questions; it found an unspecified rule (free items) in a well-covered module.
- **Flaky tests** come from shared state, time, randomness and order; random order and injected clocks expose and fix them.
- **ESLint finds real bugs without running code**; keep rules that earn their place. **Prettier** ends style debates.
- **Dependency health is continuous work**: outdated, audit with judgment, knip for phantom and unused packages.

---

## Practical exercises

**1. Find the missing tests.** For `discountFor`, list the boundary cases a complete test suite needs. Compare with
[test/node/cart.test.js](examples/10-testing/test/node/cart.test.js). Which one would you add?

<details>
<summary>Solution</summary>

No coupon; percent and fixed types; rounding (x.5); discount larger than the amount; minimum subtotal below, at and above; expiry before, at and
after; a coupon with `minSubtotal: 0` (falsy: the code treats it as "no minimum", which happens to be right); an unknown `type` (the code treats it as
fixed: is that intended?); percent above 100 (capped by `Math.min`). The last two are not tested: they are specification questions to ask before
writing tests.

</details>

**2. Remove a mock.** A test replaces the repository with `{ save: vi.fn().mockResolvedValue({ id: 1 }) }` and checks that the service returns
`{ id: 1 }`. What does it prove, and what would you write instead?

<details>
<summary>Solution</summary>

It proves the service returns what `save` returns: almost nothing. Keep a fake (`createMemoryOrders`) in the service unit tests, checking what was
saved, and test the real repository against PostgreSQL in an integration test, including its constraints.

</details>

**3. Kill a mutant.** Run `npx stryker run stryker.weak.config.json`, pick three surviving mutants, and add the weakest possible test that kills
each. Then compare your tests with the real suite.

**4. Fix a flaky test.**

```js
test('order is created today', async () => {
  const order = await service.placeOrder({ userId: 'u1', items });
  assert.equal(order.createdAt.slice(0, 10), new Date().toISOString().slice(0, 10));
});
```

<details>
<summary>Solution</summary>

It fails when the test runs across midnight UTC (the order is created at 23:59:59.999, the check runs at 00:00:00.001), and it tests the clock
rather than the service. Inject a fixed clock and assert the exact value: `clock: () => new Date('2026-12-02T10:00:00Z')`, then
`assert.equal(order.createdAt, '2026-12-02T10:00:00.000Z')`.

</details>

**5. Lint your own project.** Add the `eslint.config.js` from this chapter to a project you work on. Which rules report problems? For each rule,
classify the findings as real bugs or noise, and decide whether to keep it.

**6. Audit for real.** Run `npm audit` and `npm audit --omit=dev` on a project you work on. For one finding, determine whether the vulnerable code is
reachable from your application, what the suggested fix would change, and what you would do.

<details>
<summary>Hint</summary>

`npm explain <package>` shows who depends on it. The advisory page describes the vulnerable function and the conditions. Check whether your code (or
the code that uses it) passes attacker-controlled data to that function. Then compare the "fix" version with what you have: is it an upgrade, a
downgrade, a major change?

</details>

---

## Related files

- Previous: [09-Performance-and-Scalability.md](09-Performance-and-Scalability.md)
- [00-README.md](00-README.md): roadmap
- [examples/10-testing/](examples/10-testing/): code, tests in three runners, Stryker, ESLint, Prettier and knip configs; `sh run-all.sh`
- Next: [11-TypeScript-with-NodeJS.md](11-TypeScript-with-NodeJS.md): configuration, types, generics, type-safe Express, typed errors

## Sources

- [Node.js 26: Test runner](https://nodejs.org/docs/latest-v26.x/api/test.html)
- [Vitest](https://vitest.dev/), [Jest: ECMAScript modules](https://jestjs.io/docs/ecmascript-modules), [Supertest](https://github.com/ladjs/supertest)
- [Stryker Mutator](https://stryker-mutator.io/)
- [ESLint: configuration files](https://eslint.org/docs/latest/use/configure/configuration-files), [eslint-plugin-n](https://github.com/eslint-community/eslint-plugin-n),
  [Prettier](https://prettier.io/)
- [knip](https://knip.dev/), [npm audit](https://docs.npmjs.com/cli/commands/npm-audit)
- [Kent C. Dodds: The testing trophy](https://kentcdodds.com/blog/the-testing-trophy-and-testing-classifications)
- [Martin Fowler: Mocks aren't stubs](https://martinfowler.com/articles/mocksArentStubs.html)
