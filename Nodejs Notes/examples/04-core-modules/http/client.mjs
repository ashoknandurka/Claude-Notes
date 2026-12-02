// file: http/client.mjs
// A typed wrapper for calling another service: timeout, error class, JSON.
export class HttpError extends Error {
  constructor(status, body, url) {
    super(`HTTP ${status} from ${new URL(url).host}`);
    this.name = 'HttpError';
    this.status = status;
    this.body = body;
  }
}

export async function requestJson(url, { method = 'GET', body, headers, timeoutMs = 5000, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const res = await fetch(url, {
    method,
    headers: { accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const text = await res.text();                   // always consume the body: frees the connection
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new HttpError(res.status, data, url);
  return data;
}
