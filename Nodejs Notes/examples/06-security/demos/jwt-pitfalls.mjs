// file: demos/jwt-pitfalls.mjs
import { SignJWT, UnsecuredJWT, decodeJwt, jwtVerify } from 'jose';
import { randomBytes } from 'node:crypto';

const key = randomBytes(32);
const token = await new SignJWT({ role: 'customer', email: 'asha@example.com' })
  .setProtectedHeader({ alg: 'HS256' }).setSubject('7').setIssuer('shop-api').setAudience('shop-web')
  .setExpirationTime('15m').sign(key);

console.log('a JWT is three base64url parts:', token.split('.').length);
console.log('anyone can read the payload:', decodeJwt(token));

const check = async (label, t, options = {}) => {
  try {
    await jwtVerify(t, key, { algorithms: ['HS256'], issuer: 'shop-api', audience: 'shop-web', ...options });
    console.log(label.padEnd(26), 'accepted');
  } catch (e) { console.log(label.padEnd(26), 'rejected:', e.code); }
};
await check('valid', token);
const [h, , s] = token.split('.');
const forged = Buffer.from(JSON.stringify({ ...decodeJwt(token), role: 'admin' })).toString('base64url');
await check('payload changed to admin', `${h}.${forged}.${s}`);
await check('alg "none"', new UnsecuredJWT({ sub: '7', role: 'admin' }).setIssuer('shop-api').setAudience('shop-web').encode());
await check('token for another service', token, { audience: 'billing' });
await check('expired', token, { currentDate: new Date(Date.now() + 16 * 60_000) });
await check('signed with another key', await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).sign(randomBytes(32)));
