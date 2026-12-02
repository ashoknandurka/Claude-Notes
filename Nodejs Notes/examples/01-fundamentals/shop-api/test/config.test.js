// file: test/config.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPort } from '#config';

test('accepts valid ports and a default', () => {
  assert.equal(readPort('8080'), 8080);
  assert.equal(readPort(undefined), 3000);
});

for (const bad of ['', '  ', 'abc', '70000', '-1', '1.5']) {
  test(`rejects PORT=${JSON.stringify(bad)}`, () => {
    assert.throws(() => readPort(bad), /PORT must be/);
  });
}
