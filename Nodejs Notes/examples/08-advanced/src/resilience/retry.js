// file: src/resilience/retry.js
// Retries an async operation with exponential backoff and "full jitter":
// wait a random time between 0 and base * 2^attempt (capped), so that many clients do not retry in lockstep.
export async function retry(fn, {
  attempts = 3, baseMs = 100, maxMs = 5_000, isRetryable = () => true, signal, onRetry = () => {},
  sleep = (ms, sig) => new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    sig?.addEventListener('abort', () => { clearTimeout(t); reject(sig.reason); }, { once: true });
  }),
} = {}) {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= attempts || !isRetryable(err)) throw err;
      const delay = err.retryAfterMs ?? Math.random() * Math.min(maxMs, baseMs * 2 ** (attempt - 1));
      onRetry({ attempt, delay, err });
      await sleep(delay, signal);
    }
  }
}

// What is worth retrying when calling another HTTP service.
export function isRetryableHttpError(err) {
  if (err?.name === 'TimeoutError') return true;                       // the attempt took too long
  if (err?.name === 'CircuitOpenError') return false;                   // retrying an open circuit only adds load
  if (typeof err?.status === 'number') return [429, 502, 503, 504].includes(err.status);   // never other 4xx: they will fail again
  return err?.name === 'TypeError' && err.message === 'fetch failed';   // connection refused or reset
}
