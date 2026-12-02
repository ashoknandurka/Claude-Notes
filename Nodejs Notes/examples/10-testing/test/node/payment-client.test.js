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
