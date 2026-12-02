// file: test/passwords.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, needsRehash, verifyPassword } from '../src/lib/passwords.js';
import { loadConfig } from '../src/config.js';
import { inspect } from 'node:util';

test('hash format, salt, verification and Unicode normalization', async () => {
  const a = await hashPassword('Café password');
  const b = await hashPassword('Café password');
  assert.match(a, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
  assert.notEqual(a, b);
  assert.ok(await verifyPassword('Café password', a));
  assert.equal(await verifyPassword('Cafe password', a), false);
  assert.equal(await verifyPassword('x', 'not a hash'), false);
});

test('weaker stored parameters need a rehash', async () => {
  const weak = await hashPassword('pw', { memory: 4096, passes: 1, parallelism: 1 });
  assert.ok(await verifyPassword('pw', weak));
  assert.ok(needsRehash(weak));
  assert.equal(needsRehash(await hashPassword('pw')), false);
});

test('configuration: weak secrets are rejected, secrets are never printed', () => {
  assert.throws(() => loadConfig({ ACCESS_TOKEN_SECRET: 'secret' }), /ACCESS_TOKEN_SECRET: must be at least 32 bytes/);
  const secret = 'x'.repeat(43);
  const config = loadConfig({ ACCESS_TOKEN_SECRET: secret, CORS_ORIGINS: 'https://a.example, https://b.example' });
  assert.deepEqual(config.CORS_ORIGINS, ['https://a.example', 'https://b.example']);
  assert.doesNotMatch(JSON.stringify(config), /xxxx/);
  assert.doesNotMatch(inspect(config), /xxxx/);
  assert.throws(() => loadConfig({ ACCESS_TOKEN_SECRET: secret, CORS_ORIGINS: 'not a url' }), /CORS_ORIGINS/);
});
