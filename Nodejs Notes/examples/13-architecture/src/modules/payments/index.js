// file: src/modules/payments/index.js
// The factory pattern: callers ask for "a payment gateway" and get the right implementation for the configuration.
// Every gateway has the same interface: charge({ amountCents, token, idempotencyKey }) -> { id }.
import { DomainError } from '../../shared/errors.js';

export function createPaymentGateway(config, { fetch = globalThis.fetch } = {}) {
  switch (config.provider) {
    case 'fake': return createFakeGateway(config);
    case 'http': return createHttpGateway(config, fetch);
    default: throw new Error(`Unknown payment provider: ${config.provider}`);
  }
}

// For development and tests. Token "tok_declined" is declined, like the test cards of real providers.
function createFakeGateway({ delayMs = 0 } = {}) {
  const charges = new Map();
  return {
    charges,
    async charge({ amountCents, token, idempotencyKey }) {
      await new Promise((r) => setTimeout(r, delayMs));
      if (token === 'tok_declined') throw new DomainError('card_declined', 'Card declined');
      if (!charges.has(idempotencyKey)) charges.set(idempotencyKey, { id: `ch_${charges.size + 1}`, amountCents });
      return charges.get(idempotencyKey);
    },
  };
}

// A real provider over HTTP, with a timeout and an idempotency key (chapter 8).
function createHttpGateway({ url, apiKey, timeoutMs = 5_000 }, fetch) {
  return {
    async charge({ amountCents, token, idempotencyKey }) {
      const res = await fetch(`${url}/charges`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}`, 'idempotency-key': idempotencyKey },
        body: JSON.stringify({ amount: amountCents, currency: 'usd', source: token }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await res.json();
      if (res.status === 402) throw new DomainError('card_declined', 'Card declined');
      if (!res.ok) throw new Error(`payment provider returned ${res.status}`);
      return { id: body.id };
    },
  };
}
