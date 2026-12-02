// file: test/uploads.test.js
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { product, startApp } from './helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);
let app, id;
before(async () => {
  app = await startApp();
  id = (await app.request('POST', '/api/v1/products', { json: product() })).body.data.id;
});
after(() => app.close());

const upload = (productId, bytes, { field = 'image', filename = 'photo.png', type = 'image/png' } = {}) => {
  const form = new FormData();
  form.append(field, new Blob([bytes], { type }), filename);
  return fetch(`${app.base}/api/v1/products/${productId}/images`, { method: 'POST', body: form })
    .then(async (r) => ({ status: r.status, body: await r.json() }));
};
const leftoverTemps = async () => (await readdir(tmpdir())).filter((f) => f.startsWith('upload-'));

test('a real PNG is stored under a generated name', async () => {
  const res = await upload(id, PNG, { filename: '../../etc/evil.png' });
  assert.equal(res.status, 201);
  assert.match(res.body.data.file, /^[0-9a-f-]{36}\.png$/);
  assert.equal(res.body.data.originalName, 'evil.png');     // multer drops the directory part; still only data
  assert.deepEqual(await readFile(path.join(app.uploadsDir, res.body.data.file)), PNG);
});

test('a file that only claims to be an image is rejected, and not kept', async () => {
  const res = await upload(id, Buffer.from('<script>alert(1)</script>'), { filename: 'x.png', type: 'image/png' });
  assert.equal(res.status, 415);
  assert.deepEqual(await leftoverTemps(), []);
});

test('a file over the size limit is a 413', async () => {
  const res = await upload(id, Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]));
  assert.equal(res.status, 413);
  assert.equal(res.body.error.code, 'LIMIT_FILE_SIZE');
  assert.deepEqual(await leftoverTemps(), []);
});

test('a missing file or a wrong field name is a 400', async () => {
  assert.equal((await upload(id, PNG, { field: 'photo' })).status, 400);
  const empty = await fetch(`${app.base}/api/v1/products/${id}/images`, { method: 'POST', body: new FormData() });
  assert.equal(empty.status, 400);
});

test('uploading to a missing product is a 404', async () => {
  assert.equal((await upload(9999, PNG)).status, 404);
});

test('the server still answers on the same connection after a rejected upload', async () => {
  await upload(id, Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]));
  assert.equal((await app.request('GET', '/health')).status, 200);
});
