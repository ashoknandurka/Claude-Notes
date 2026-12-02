// file: test/tokens.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { SignJWT } from 'jose';
import { signAccessToken, verifyAccessToken } from '../src/lib/tokens.js';
import { startApp } from './helpers.js';
import { createUsersRepository } from '../src/modules/auth/users.repository.js';
import { hashPassword } from '../src/lib/passwords.js';

const key = randomBytes(32);
const build = (alg = 'HS256', aud = 'shop-web', iss = 'shop-api') =>
  new SignJWT({ role: 'admin' }).setProtectedHeader({ alg }).setSubject('1').setIssuer(iss).setAudience(aud).setExpirationTime('5m');

test('a valid token is accepted', async () => {
  assert.equal((await verifyAccessToken(await signAccessToken({ id: 1, role: 'customer' }, key), key)).sub, '1');
});
test('only the expected algorithm, issuer and audience are accepted', async () => {
  assert.equal(await verifyAccessToken(await build('HS512').sign(key), key), null);
  assert.equal(await verifyAccessToken(await build('HS256', 'billing').sign(key), key), null);
  assert.equal(await verifyAccessToken(await build('HS256', 'shop-web', 'evil').sign(key), key), null);
});

test('only the Bearer scheme is accepted', async () => {
  const app = await startApp();
  try {
    const { token } = await app.registerAndLogin('scheme@example.com');
    assert.equal((await app.request('GET', '/auth/me', { headers: { authorization: `Basic ${token}` } })).status, 401);
    assert.equal((await app.request('GET', '/auth/me', { headers: { authorization: `Bearer ${token}` } })).status, 200);
  } finally { await app.close(); }
});

test('refresh tokens expire after 30 days', async () => {
  let t = Date.now();
  const app = await startApp({ now: () => t });
  try {
    const { cookie } = await app.registerAndLogin('old@example.com');
    t += 30 * 24 * 3600 * 1000;
    assert.equal((await app.request('POST', '/auth/refresh', { cookie })).status, 401);
  } finally { await app.close(); }
});

test('a hash with old parameters is upgraded at the next successful login', async () => {
  const users = createUsersRepository();
  const weak = await hashPassword('long enough password', { memory: 4096, passes: 2, parallelism: 1 });
  const { id } = await users.insert({ email: 'legacy@example.com', passwordHash: weak });
  const app = await startApp({ users });
  try {
    const res = await app.request('POST', '/auth/login', { json: { email: 'legacy@example.com', password: 'long enough password' } });
    assert.equal(res.status, 200);
    assert.match((await users.findById(id)).passwordHash, /m=19456/);
  } finally { await app.close(); }
});
