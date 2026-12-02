// file: crypto/hash-hmac.mjs
import { createHash, createHmac, hash, timingSafeEqual } from 'node:crypto';

console.log('sha256 :', createHash('sha256').update('hello').digest('hex'));
console.log('one-shot:', hash('sha256', 'hello'));                   // same, for small inputs

// Verifying a webhook: the sender signs the raw body with a shared secret.
const secret = 'whsec_test_secret';
const sign = (body) => createHmac('sha256', secret).update(body).digest('hex');

export function verifySignature(rawBody, signatureHex) {
  const expected = Buffer.from(sign(rawBody), 'hex');
  const given = Buffer.from(String(signatureHex), 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}
const body = '{"event":"payment.succeeded","amount":500}';
console.log('valid    :', verifySignature(body, sign(body)));
console.log('tampered :', verifySignature(body.replace('500', '50000'), sign(body)));
console.log('garbage  :', verifySignature(body, 'zz'));
console.log('reparsed :', verifySignature(JSON.stringify(JSON.parse(body), null, 1), sign(body)));
