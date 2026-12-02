// file: test/observability.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryLogger, startApp } from './helpers.js';
import { requestContext } from '../src/context.js';

test('every log line of a request carries its request id; secrets are redacted', async () => {
  const { logger, lines } = memoryLogger();
  requestContext.run({ requestId: 'req-42' }, () => logger.info({ user: { email: 'a@example.com', password: 'hunter2', token: 'abc' } }, 'login'));
  logger.info('outside a request');
  assert.equal(lines[0].requestId, 'req-42');
  assert.equal(lines[0].user.password, '[redacted]');
  assert.equal(lines[0].user.token, '[redacted]');
  assert.equal(lines[1].requestId, undefined);
  assert.match(lines[0].time, /^\d{4}-\d\d-\d\dT/);
});

test('errors are logged with message and stack, not as {}', async () => {
  const { logger, lines } = memoryLogger();
  logger.error({ err: new Error('db down') }, 'failed');
  assert.equal(lines[0].err.message, 'db down');
  assert.match(lines[0].err.stack, /Error: db down/);
});

test('the access log hides authorization and cookie headers', async () => {
  const app = await startApp();
  try {
    await fetch(`${app.url}/products/1`, { headers: { authorization: 'Bearer secret-token', cookie: 'sid=abc', 'x-request-id': 'r-1' } });
    await new Promise((r) => setTimeout(r, 50));
    const line = app.lines.find((l) => l.req?.url === '/products/1');
    assert.equal(line.req.headers.authorization, '[redacted]');
    assert.equal(line.req.headers.cookie, '[redacted]');
    assert.equal(line.requestId, 'r-1');
    assert.equal(line.res.statusCode, 200);
  } finally { app.close(); }
});

test('metrics use the route pattern, not the URL (bounded label values)', async () => {
  const app = await startApp();
  try {
    for (const id of [1, 2, 3, 99999]) await fetch(`${app.url}/products/${id}`);
    const text = await (await fetch(`${app.url}/metrics`)).text();
    assert.match(text, /http_request_duration_seconds_count\{method="GET",route="\/products\/:id",status="200"\} 3/);
    assert.match(text, /route="\/products\/:id",status="404"\} 1/);
    assert.doesNotMatch(text, /route="\/products\/2"/);
    assert.match(text, /nodejs_eventloop_lag_p99_seconds/);
    assert.match(text, /^http_requests_in_flight 0$/m);
  } finally { app.close(); }
});
