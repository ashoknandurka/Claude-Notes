// file: test/config.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.js';

test('defaults apply when variables are missing', () => {
  const c = loadConfig({});
  assert.deepEqual([c.PORT, c.TRUST_PROXY, c.NODE_ENV], [3000, 0, 'development']);
});
test('valid values are converted to numbers', () => {
  assert.equal(loadConfig({ PORT: '8080' }).PORT, 8080);
});
for (const [name, value] of [['PORT', ''], ['PORT', ' '], ['PORT', '70000'], ['PORT', 'abc'], ['PORT', '80.5'],
  ['RATE_LIMIT_PER_MINUTE', '0'], ['NODE_ENV', 'prod'], ['TRUST_PROXY', '-1']]) {
  test(`rejects ${name}=${JSON.stringify(value)} with a clear message`, () => {
    assert.throws(() => loadConfig({ [name]: value }), new RegExp(`Invalid configuration:\\n  ${name}:`));
  });
}
