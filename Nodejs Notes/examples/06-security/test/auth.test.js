// file: test/auth.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { decodeJwt } from 'jose';
import { startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.close());

test('register, login, then /me with the access token', async () => {
  const { token, res } = await app.registerAndLogin('asha@example.com');
  assert.equal(res.status, 200);
  const me = await app.request('GET', '/auth/me', { token });
  assert.deepEqual(me.body.data, { id: res.body.data.user.id, role: 'customer' });
  const claims = decodeJwt(token);
  assert.equal(claims.exp - claims.iat, 15 * 60);
  assert.equal(claims.password, undefined);
  assert.equal(JSON.stringify(res.body).includes('argon2'), false);
});

test('the refresh token cookie is HttpOnly, SameSite=Strict, limited to /auth', async () => {
  const { res } = await app.registerAndLogin('cookie@example.com');
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith('refresh_token='));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\/auth/);
});

test('registration rules: short passwords, invalid and duplicate emails', async () => {
  assert.equal((await app.request('POST', '/auth/register', { json: { email: 'a@example.com', password: 'short' } })).status, 422);
  assert.equal((await app.request('POST', '/auth/register', { json: { email: 'nope', password: 'long enough password' } })).status, 422);
  await app.request('POST', '/auth/register', { json: { email: 'dup@example.com', password: 'long enough password' } });
  assert.equal((await app.request('POST', '/auth/register', { json: { email: 'DUP@example.com', password: 'long enough password' } })).status, 409);
  const extra = await app.request('POST', '/auth/register', { json: { email: 'r@example.com', password: 'long enough password', role: 'admin' } });
  assert.equal(extra.status, 422);                       // no mass assignment of roles
});

test('wrong password and unknown email get the same answer', async () => {
  await app.registerAndLogin('known@example.com');
  const wrong = await app.request('POST', '/auth/login', { json: { email: 'known@example.com', password: 'wrong password!!' } });
  const unknown = await app.request('POST', '/auth/login', { json: { email: 'nobody@example.com', password: 'wrong password!!' } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, unknown.body);
  assert.equal(wrong.headers.get('www-authenticate'), 'Bearer');
});

test('tokens: missing, malformed, tampered and wrong-secret tokens are 401', async () => {
  const { token } = await app.registerAndLogin('tok@example.com');
  const [h, p, s] = token.split('.');
  const asAdmin = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), role: 'admin' })).toString('base64url');
  const other = await startApp();
  const foreign = (await other.registerAndLogin('tok@example.com')).token;
  await other.close();
  for (const [label, headers] of [['none', {}], ['basic', { authorization: 'Basic abc' }], ['garbage', { authorization: 'Bearer abc' }],
    ['tampered', { authorization: `Bearer ${h}.${asAdmin}.${s}` }], ['other secret', { authorization: `Bearer ${foreign}` }]]) {
    assert.equal((await app.request('GET', '/auth/me', { headers })).status, 401, label);
  }
});

test('refresh rotates the token; reusing an old one revokes the whole family', async () => {
  const { cookie: first } = await app.registerAndLogin('rot@example.com');
  const r1 = await app.request('POST', '/auth/refresh', { cookie: first });
  assert.equal(r1.status, 200);
  const second = app.cookieFrom(r1);
  assert.notEqual(second, first);

  const replay = await app.request('POST', '/auth/refresh', { cookie: first });       // the stolen, old token
  assert.equal(replay.status, 401);
  assert.match(replay.body.error.message, /reuse/);
  assert.equal((await app.request('POST', '/auth/refresh', { cookie: second })).status, 401);   // family revoked
});

test('two concurrent refreshes with one token: only one succeeds', async () => {
  const { cookie } = await app.registerAndLogin('race@example.com');
  const results = await Promise.all([1, 2].map(() => app.request('POST', '/auth/refresh', { cookie })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
});

test('logout revokes the refresh token and clears the cookie', async () => {
  const { cookie } = await app.registerAndLogin('out@example.com');
  const res = await app.request('POST', '/auth/logout', { cookie });
  assert.equal(res.status, 204);
  assert.match(res.headers.getSetCookie()[0], /refresh_token=;/);
  assert.equal((await app.request('POST', '/auth/refresh', { cookie })).status, 401);
});

test('logout-all revokes every session of the user', async () => {
  const a = await app.registerAndLogin('all@example.com');
  const b = await app.request('POST', '/auth/login', { json: { email: 'all@example.com', password: 'correct horse battery' } });
  assert.equal((await app.request('POST', '/auth/logout-all', { token: a.token })).status, 204);
  assert.equal((await app.request('POST', '/auth/refresh', { cookie: a.cookie })).status, 401);
  assert.equal((await app.request('POST', '/auth/refresh', { cookie: app.cookieFrom(b) })).status, 401);
});

test('an expired access token is rejected', async () => {
  let t = Date.now();
  const timed = await startApp({ now: () => t });
  try {
    const { token } = await timed.registerAndLogin('exp@example.com');
    assert.equal((await timed.request('GET', '/auth/me', { token })).status, 200);
    const real = Date.now;
    Date.now = () => real() + 16 * 60 * 1000;                     // jose reads the clock when verifying
    try { assert.equal((await timed.request('GET', '/auth/me', { token })).status, 401); } finally { Date.now = real; }
  } finally { await timed.close(); }
});
