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
