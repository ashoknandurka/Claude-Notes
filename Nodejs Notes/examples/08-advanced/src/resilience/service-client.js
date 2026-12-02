// file: src/resilience/service-client.js
import { createCircuitBreaker } from './circuit-breaker.js';
import { isRetryableHttpError, retry } from './retry.js';

export class HttpError extends Error {
  constructor(status, retryAfterMs) { super(`HTTP ${status}`); this.name = 'HttpError'; this.status = status; this.retryAfterMs = retryAfterMs; }
}

// A client for another service: timeout per attempt, retries for safe requests, and a circuit breaker around it all.
export function createServiceClient(baseUrl, { timeoutMs = 1_000, attempts = 3, breaker, sleep } = {}) {
  breaker ??= createCircuitBreaker({ name: new URL(baseUrl).host, isFailure: (e) => e.name !== 'HttpError' || e.status >= 500 });

  async function once(path, init) {
    const res = await fetch(new URL(path, baseUrl), { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      await res.body?.cancel();
      const retryAfter = Number(res.headers.get('retry-after'));
      throw new HttpError(res.status, Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 5) * 1000 : undefined);
    }
    return res.json();
  }

  return {
    breaker,
    // GET is idempotent, so retrying is safe. A POST would need an idempotency key (see idempotency.js).
    get: (path) => retry(() => breaker.call(() => once(path)), { attempts, isRetryable: isRetryableHttpError, sleep }),
    post: (path, body, { idempotencyKey } = {}) => retry(() => breaker.call(() => once(path, {
      method: 'POST', headers: { 'content-type': 'application/json', ...(idempotencyKey && { 'idempotency-key': idempotencyKey }) },
      body: JSON.stringify(body),
    })), { attempts: idempotencyKey ? attempts : 1, isRetryable: isRetryableHttpError, sleep }),
  };
}
