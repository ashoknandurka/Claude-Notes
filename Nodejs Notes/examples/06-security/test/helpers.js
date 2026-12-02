// file: test/helpers.js
import { randomBytes } from 'node:crypto';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

export const WEB = 'http://localhost:5173';

export async function startApp(options = {}) {
  const config = loadConfig({
    NODE_ENV: 'test', ACCESS_TOKEN_SECRET: randomBytes(32).toString('base64url'), CORS_ORIGINS: WEB, ...options.env,
  });
  const logs = [];
  const app = createApp({ config, log: (e) => logs.push(e), authRequestsPerMinute: 1000, ...options });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;

  const request = async (method, url, { json, headers = {}, token, cookie } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: {
        ...(json !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
        ...(cookie && { cookie }),
        ...headers,
      },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
    const text = await res.text();
    const isJson = res.headers.get('content-type')?.includes('json');
    return { status: res.status, headers: res.headers, body: isJson ? JSON.parse(text) : text || null };
  };
  const cookieFrom = (res) => res.headers.getSetCookie().find((c) => c.startsWith('refresh_token='))?.split(';')[0];

  async function registerAndLogin(email, password = 'correct horse battery') {
    await request('POST', '/auth/register', { json: { email, password } });
    const res = await request('POST', '/auth/login', { json: { email, password } });
    return { token: res.body.data?.accessToken, cookie: cookieFrom(res), res, id: res.body.data?.user.id };
  }
  return { base, config, request, cookieFrom, registerAndLogin, logs, close: () => new Promise((r) => server.close(r)) };
}
