// file: test/helpers.js
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

// Starts the app on a free port. Returns helpers for requests.
export async function startApp({ env = {}, ...options } = {}) {
  const uploadsDir = await mkdtemp(path.join(tmpdir(), 'uploads-test-'));
  const config = loadConfig({ NODE_ENV: 'test', UPLOADS_DIR: uploadsDir, RATE_LIMIT_PER_MINUTE: '1000', ...env });
  const logs = { access: [], error: [] };
  const app = createApp({
    config,
    log: { access: (l) => logs.access.push(l), error: (e) => logs.error.push(e) },
    ...options,
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://localhost:${server.address().port}`;

  const request = async (method, url, { json, headers = {}, body } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: json === undefined ? headers : { 'content-type': 'application/json', ...headers },
      body: json === undefined ? body : JSON.stringify(json),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
  };
  return { base, request, logs, uploadsDir, close: () => new Promise((r) => server.close(r)) };
}

export const product = (overrides = {}) => ({ name: 'Keyboard', priceInCents: 4999, category: 'electronics', ...overrides });
