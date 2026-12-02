// file: crypto/random.mjs
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
console.log('uuid v4     :', randomUUID());
console.log('reset token :', randomBytes(32).toString('base64url'));
console.log('6-digit OTP :', String(randomInt(0, 1_000_000)).padStart(6, '0'));
console.log('same in browsers:', typeof globalThis.crypto.getRandomValues);
