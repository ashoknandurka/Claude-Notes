// file: test/authorization.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startApp } from './helpers.js';
import { createOrdersRepository } from '../src/modules/orders/orders.routes.js';
import { createUsersRepository } from '../src/modules/auth/users.repository.js';
import { hashPassword } from '../src/lib/passwords.js';

let app, asha, ravi, admin;
before(async () => {
  const users = createUsersRepository();
  await users.insert({ email: 'admin@example.com', passwordHash: await hashPassword('admin password!!'), role: 'admin' });
  const orders = createOrdersRepository([{ id: 1, userId: 2, total: 500 }, { id: 2, userId: 3, total: 900 }]);
  app = await startApp({ users, orders });
  asha = await app.registerAndLogin('asha@example.com');     // id 2, owns order 1
  ravi = await app.registerAndLogin('ravi@example.com');     // id 3, owns order 2
  const res = await app.request('POST', '/auth/login', { json: { email: 'admin@example.com', password: 'admin password!!' } });
  admin = { token: res.body.data.accessToken };
});
after(() => app.close());

test('users see only their own orders', async () => {
  assert.deepEqual((await app.request('GET', '/orders', { token: asha.token })).body.data.map((o) => o.id), [1]);
  assert.equal((await app.request('GET', '/orders/1', { token: asha.token })).status, 200);
});

test("another user's order is a 404, the same as a missing one (no IDOR)", async () => {
  const other = await app.request('GET', '/orders/2', { token: asha.token });
  const missing = await app.request('GET', '/orders/999', { token: asha.token });
  assert.equal(other.status, 404);
  assert.deepEqual(other.body, missing.body);
});

test('admins see everything', async () => {
  assert.equal((await app.request('GET', '/orders', { token: admin.token })).body.data.length, 2);
  assert.equal((await app.request('GET', '/orders/2', { token: admin.token })).status, 200);
});

test('role checks: 401 without login, 403 for the wrong role, 200 for the right one', async () => {
  assert.equal((await app.request('POST', '/orders/1/refund')).status, 401);
  assert.equal((await app.request('POST', '/orders/1/refund', { token: ravi.token })).status, 403);
  assert.equal((await app.request('POST', '/orders/1/refund', { token: admin.token })).status, 200);
});
