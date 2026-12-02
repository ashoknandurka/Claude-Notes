// file: src/lib/tokens.js
import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify, errors } from 'jose';

const ISSUER = 'shop-api';
const AUDIENCE = 'shop-web';
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

export async function signAccessToken(user, key, { now = Date.now() } = {}) {
  return new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(String(user.id))
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(Math.floor(now / 1000))
    .setExpirationTime(Math.floor(now / 1000) + ACCESS_TOKEN_TTL_SECONDS)
    .sign(key);
}

// Returns the claims, or null for any invalid token: bad signature, expired, wrong issuer or audience.
export async function verifyAccessToken(token, key, { now = Date.now() } = {}) {
  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['HS256'],                     // never accept the algorithm the token asks for
      issuer: ISSUER,
      audience: AUDIENCE,
      currentDate: new Date(now),
      clockTolerance: 5,                         // seconds, for clocks that differ slightly
    });
    return payload;
  } catch (err) {
    if (err instanceof errors.JOSEError) return null;
    throw err;
  }
}

// Refresh tokens are random, not JWTs. The database stores only their hash.
export const newRefreshToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token) => createHash('sha256').update(token).digest('hex');
