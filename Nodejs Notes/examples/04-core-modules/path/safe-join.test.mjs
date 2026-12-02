// file: path/safe-join.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { safeJoin, safeRealPath } from './safe-join.mjs';
const base = '/srv/uploads';

test('allows normal names, including dots inside the base', () => {
  assert.equal(safeJoin(base, 'a.png'), '/srv/uploads/a.png');
  assert.equal(safeJoin(base, 'users/7/a.png'), '/srv/uploads/users/7/a.png');
  assert.equal(safeJoin(base, 'users/../a.png'), '/srv/uploads/a.png');
  assert.equal(safeJoin(base, '..hidden'), '/srv/uploads/..hidden');
});
for (const bad of ['../etc/passwd', 'users/../../etc/passwd', '/etc/passwd', '', '.', 'a\0.png',
  '../uploads-other/x', '..', 'users/../..', decodeURIComponent('..%2fsecret')]) {
  test(`rejects ${JSON.stringify(bad)}`, () => assert.throws(() => safeJoin(base, bad)));
}
test('a symbolic link that points outside is rejected', async () => {
  const dir = '/tmp/safe-join-test';
  await rm(dir, { recursive: true, force: true });
  await mkdir(`${dir}/base`, { recursive: true });
  await writeFile(`${dir}/secret.txt`, 'secret');
  await writeFile(`${dir}/base/ok.txt`, 'ok');
  await symlink(`${dir}/secret.txt`, `${dir}/base/link.txt`);
  assert.equal(safeJoin(`${dir}/base`, 'link.txt'), `${dir}/base/link.txt`);   // looks safe
  await assert.rejects(safeRealPath(`${dir}/base`, 'link.txt'), /escapes/);
  assert.equal(await safeRealPath(`${dir}/base`, 'ok.txt'), `${dir}/base/ok.txt`);
});
