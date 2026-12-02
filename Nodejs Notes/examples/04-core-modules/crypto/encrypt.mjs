// file: crypto/encrypt.mjs
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// AES-256-GCM: encrypts and detects tampering. Key: 32 random bytes from a secret store.
export function encrypt(plaintext, key) {
  const iv = randomBytes(12);                              // never reuse an IV with the same key
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
export function decrypt(token, key) {
  const [iv, tag, data] = token.split('.').map((s) => Buffer.from(s, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');   // final() throws if altered
}
if (import.meta.main) {
  const key = randomBytes(32);
  const token = encrypt('PAN 4111 1111 1111 1111', key);
  console.log('token  :', token);
  console.log('decrypt:', decrypt(token, key));
  const [iv, tag, data] = token.split('.');
  const flipped = Buffer.from(data, 'base64url'); flipped[0] ^= 1;
  try { decrypt([iv, tag, flipped.toString('base64url')].join('.'), key); }
  catch (e) { console.log('tampered:', e.message); }
  try { decrypt(token, randomBytes(32)); } catch (e) { console.log('wrong key:', e.message); }
}
