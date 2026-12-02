// file: core.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { readFile, readdir, mkdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { hashPassword, verifyPassword } from './crypto/passwords.mjs';
import { encrypt, decrypt } from './crypto/encrypt.mjs';
import { verifySignature } from './crypto/hash-hmac.mjs';
import { writeFileAtomic } from './fs/atomic-write.mjs';
import { readJsonIfExists } from './fs/exists.mjs';
import { detectType } from './buffer/file-type.mjs';
import { BatchWriter } from './stream/batch-writable.mjs';
import { PagedReader } from './stream/paginated-readable.mjs';
import { requestJson, HttpError } from './http/client.mjs';

test('passwords: verify, reject, normalize Unicode, unknown format', async () => {
  const stored = await hashPassword('Cafe\u0301');                     // é written as e + accent
  assert.ok(await verifyPassword('Caf\u00e9', stored));                 // é as one character
  assert.ok(await verifyPassword('Cafe\u0301', stored));
  assert.equal(await verifyPassword('cafe', stored), false);
  assert.equal(await verifyPassword('Café', stored.replace('scrypt', 'md5')), false);
});
test('encryption: round trip, fresh IV, tamper and wrong key', () => {
  const key = randomBytes(32);
  const a = encrypt('secret', key), b = encrypt('secret', key);
  assert.notEqual(a, b);
  assert.equal(decrypt(a, key), 'secret');
  const [iv, tag, data] = a.split('.');
  const badTag = Buffer.from(tag, 'base64url'); badTag[0] ^= 1;
  assert.throws(() => decrypt([iv, badTag.toString('base64url'), data].join('.'), key));
  assert.throws(() => decrypt(a, randomBytes(32)));
});
test('webhook signature: only the exact signature passes', () => {
  assert.equal(verifySignature('x', ''), false);
  assert.equal(verifySignature('x', undefined), false);
});
test('atomic write: content replaced, no temp files, failure cleans up', async () => {
  const dir = '/tmp/atomic-test';
  await rm(dir, { recursive: true, force: true }); await mkdir(dir);
  await writeFileAtomic(`${dir}/a.json`, '{"v":1}');
  await writeFileAtomic(`${dir}/a.json`, '{"v":2}');
  assert.equal(await readFile(`${dir}/a.json`, 'utf8'), '{"v":2}');
  await assert.rejects(writeFileAtomic(`${dir}/missing-dir/a.json`, 'x'));
  await writeFile(`${dir}/b.json`, 'x');
  await assert.rejects(writeFileAtomic(`${dir}/b.json`, Symbol('not data')));
  assert.deepEqual((await readdir(dir)).sort(), ['a.json', 'b.json']);
});
test('readJsonIfExists: only a missing file gives the fallback', async () => {
  assert.deepEqual(await readJsonIfExists('/tmp/does-not-exist.json', { d: 1 }), { d: 1 });
  await assert.rejects(readJsonIfExists('/tmp', {}), { code: 'EISDIR' });
});
test('file type: signatures, short input, empty', () => {
  assert.equal(detectType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(detectType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/png');
  assert.equal(detectType(Buffer.from([0x89, 0x50, 0x4e, 0x47])), null);
  assert.equal(detectType(Buffer.alloc(0)), null);
});
test('BatchWriter: batches, saves the remainder, propagates errors', async () => {
  const saved = [];
  await pipeline(Readable.from([1, 2, 3, 4, 5]), new BatchWriter(async (b) => saved.push(b), { batchSize: 2 }));
  assert.deepEqual(saved, [[1, 2], [3, 4], [5]]);
  await assert.rejects(pipeline(Readable.from([1]), new BatchWriter(async () => { throw new Error('db'); })), /db/);
  await assert.rejects(pipeline(Readable.from([1, 2, 3]),
    new BatchWriter(async () => { throw new Error('mid'); }, { batchSize: 1 })), /mid/);
});
test('PagedReader: reads all pages, propagates a fetch error', async () => {
  const rows = await new PagedReader(async (p) => (p < 3 ? [p] : [])).toArray();
  assert.deepEqual(rows, [0, 1, 2]);
  await assert.rejects(new PagedReader(async () => { throw new Error('boom'); }).toArray(), /boom/);
});
test('requestJson: success, HTTP error, empty body, timeout', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/slow') return setTimeout(() => res.end('{}'), 500);
    if (req.url === '/bad') return res.writeHead(400, { 'content-type': 'application/json' }).end('{"e":1}');
    if (req.url === '/empty') return res.writeHead(204).end();
    res.end(JSON.stringify({ method: req.method, type: req.headers['content-type'] ?? null }));
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try {
    assert.deepEqual(await requestJson(`${base}/x`), { method: 'GET', type: null });
    assert.deepEqual(await requestJson(`${base}/x`, { method: 'POST', body: {} }), { method: 'POST', type: 'application/json' });
    assert.equal(await requestJson(`${base}/empty`), null);
    await assert.rejects(requestJson(`${base}/bad`), (e) => e instanceof HttpError && e.status === 400 && e.body.e === 1);
    await assert.rejects(requestJson(`${base}/slow`, { timeoutMs: 50 }), { name: 'TimeoutError' });
    const ac = new AbortController(); ac.abort();
    await assert.rejects(requestJson(`${base}/x`, { signal: ac.signal }), { name: 'AbortError' });
  } finally { server.close(); }
});
