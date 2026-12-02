// file: test/architecture.test.js
// Boundaries that are only written in a README erode. As a test, they fail the build.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { checkArchitecture } from '../scripts/check-architecture.js';

const root = fileURLToPath(new URL('..', import.meta.url));

test('the application follows the module rules', () => {
  assert.deepEqual(checkArchitecture(root), []);
});

test('the checker catches each kind of violation', () => {
  assert.deepEqual(checkArchitecture(`${root}/bad`), [
    'src/modules/catalog/index.js: imports express (rule 3: HTTP only in controllers)',
    'src/modules/orders/order.js: imports node:sqlite (rule 2: domain code stays pure)',
    'src/modules/orders/orders.service.js: imports ../catalog/catalog.repository.js (rule 1: use modules/catalog/index.js)',
    'src/shared/helpers.js: imports ../modules/orders/index.js (rule 4: shared must not depend on modules)',
  ]);
});
