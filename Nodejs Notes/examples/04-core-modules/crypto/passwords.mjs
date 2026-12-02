// file: crypto/passwords.mjs
import { scrypt, randomBytes, timingSafeEqual, argon2 } from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(scrypt);
const argon2Async = promisify(argon2);

// scrypt: stable for many years. Parameters are stored with the hash, so they can change later.
const N = 2 ** 17, r = 8, p = 1, KEYLEN = 32;
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFC'), salt, KEYLEN, { N, r, p, maxmem: 256 * N * r });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}
export async function verifyPassword(password, stored) {
  const [alg, n, rr, pp, salt, key] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await scryptAsync(password.normalize('NFC'), Buffer.from(salt, 'base64url'), expected.length,
    { N: +n, r: +rr, p: +pp, maxmem: 256 * +n * +rr });
  return timingSafeEqual(actual, expected);
}
if (import.meta.main) {
  let t = performance.now();
  const stored = await hashPassword('correct horse');
  console.log('scrypt hash  :', stored.slice(0, 40) + '...', Math.round(performance.now() - t), 'ms');
  console.log('right password:', await verifyPassword('correct horse', stored));
  console.log('wrong password:', await verifyPassword('correct hors', stored));
  console.log('same password, new salt, different hash:', stored !== await hashPassword('correct horse'));

  t = performance.now();
  const tag = await argon2Async('argon2id', { message: 'correct horse', nonce: randomBytes(16),
    parallelism: 1, tagLength: 32, memory: 19456, passes: 2 });
  console.log('argon2id     :', tag.length, 'bytes', Math.round(performance.now() - t), 'ms');
}
