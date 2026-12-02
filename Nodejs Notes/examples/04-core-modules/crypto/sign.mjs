// file: crypto/sign.mjs
import { generateKeyPairSync, sign, verify, createPublicKey } from 'node:crypto';

// The private key signs (one service); anyone with the public key can verify.
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const license = Buffer.from(JSON.stringify({ customer: 'acme', seats: 50 }));
const signature = sign(null, license, privateKey);
console.log('signature bytes:', signature.length);
console.log('valid   :', verify(null, license, publicKey, signature));
console.log('modified:', verify(null, Buffer.from(license.toString().replace('50', '500')), publicKey, signature));

const pem = publicKey.export({ type: 'spki', format: 'pem' });
console.log(pem.split('\n')[0], '| round trip ok:', verify(null, license, createPublicKey(pem), signature));
const jwk = publicKey.export({ format: 'jwk' });
console.log('as JWK:', jwk.kty, jwk.crv);
