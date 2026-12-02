// file: test/config.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, describeConfig, loadConfig } from '../src/config.js';

const prod = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://shop:s3cret@db.internal:5432/shop',
  JWT_SECRET: 'x'.repeat(40),
};

test('development works with no variables at all', () => {
  const c = loadConfig({});
  assert.equal(c.env, 'development');
  assert.equal(c.port, 3000);
  assert.equal(c.isProd, false);
  assert.equal(c.trustProxy, 0);   // trust X-Forwarded-For only when told a proxy is there; otherwise clients can fake their IP
});

test('values are converted and validated', () => {
  const c = loadConfig({ ...prod, PORT: '8080', CORS_ORIGINS: 'https://shop.example, https://admin.shop.example', TRUST_PROXY: '1' });
  assert.equal(c.port, 8080);
  assert.deepEqual(c.corsOrigins, ['https://shop.example', 'https://admin.shop.example']);
  assert.equal(c.trustProxy, 1);
});

test('an empty variable means "not set", not 0', () => {
  assert.equal(loadConfig({ PORT: '' }).port, 3000);
});

test('type problems are reported together; production rules run only after they pass', () => {
  // Zod runs superRefine only on an object that already has valid types, so DATABASE_URL is not reported here...
  assert.throws(() => loadConfig({ NODE_ENV: 'production', PORT: 'eighty', LOG_LEVEL: 'loud' }), (err) => {
    assert.ok(err instanceof ConfigError);
    assert.deepEqual(err.problems, [
      'PORT Invalid input: expected number, received NaN',
      'LOG_LEVEL Invalid option: expected one of "fatal"|"error"|"warn"|"info"|"debug"|"trace"|"silent"',
    ]);
    return true;
  });
  // ...but on the next start, once PORT and LOG_LEVEL are fixed.
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), (err) => {
    assert.deepEqual(err.problems, ['DATABASE_URL is required in production', 'JWT_SECRET is required in production']);
    return true;
  });
});

test('production refuses the development secret', () => {
  assert.throws(() => loadConfig({ ...prod, JWT_SECRET: 'dev-only-secret-at-least-32-characters-long' }), /JWT_SECRET is the development secret/);
});

test('KEY_FILE reads a secret from a mounted file', () => {
  const files = { '/run/secrets/jwt': 'y'.repeat(40) + '\n' };
  const { JWT_SECRET, ...rest } = prod;
  const c = loadConfig({ ...rest, JWT_SECRET_FILE: '/run/secrets/jwt' }, { readFile: (p) => files[p] });
  assert.equal(c.jwtSecret, 'y'.repeat(40));
  assert.ok(JWT_SECRET);
});

test('a missing secret file is a configuration error', () => {
  const readFile = () => { throw new Error('ENOENT: no such file'); };
  assert.throws(() => loadConfig({ JWT_SECRET_FILE: '/nope' }, { readFile }), /cannot read secret file: ENOENT/);
});

test('the config object cannot be changed at runtime', () => {
  const c = loadConfig(prod);
  assert.throws(() => { c.port = 1; }, TypeError);
  assert.throws(() => { c.build.version = 'x'; }, TypeError);
});

test('describeConfig hides secrets', () => {
  const d = describeConfig(loadConfig(prod));
  assert.equal(d.jwtSecret, '[redacted]');
  assert.equal(d.databaseUrl, 'postgres://shop:***@db.internal:5432/shop');
  assert.doesNotMatch(JSON.stringify(d), /s3cret|xxxx/);
});
