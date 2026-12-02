// file: src/lib/passwords.js
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);

// OWASP minimum for argon2id: 19 MiB of memory, 2 passes, 1 lane.
export const DEFAULT_PARAMS = Object.freeze({ memory: 19456, passes: 2, parallelism: 1 });
const TAG_LENGTH = 32;

// Stored in the standard PHC string format, which records the parameters:
// $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>
export async function hashPassword(password, params = DEFAULT_PARAMS) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, params, TAG_LENGTH);
  const b64 = (b) => b.toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=${params.memory},t=${params.passes},p=${params.parallelism}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password, stored) {
  const parsed = parse(stored);
  if (!parsed) return false;
  const actual = await derive(password, parsed.salt, parsed.params, parsed.hash.length);
  return timingSafeEqual(actual, parsed.hash);
}

// True when a stored hash used weaker parameters than today's: rehash after a successful login.
export function needsRehash(stored, params = DEFAULT_PARAMS) {
  const parsed = parse(stored);
  return !parsed || parsed.params.memory < params.memory || parsed.params.passes < params.passes;
}

function derive(password, salt, { memory, passes, parallelism }, tagLength) {
  return argon2Async('argon2id', {
    message: Buffer.from(password.normalize('NFC')), nonce: salt, memory, passes, parallelism, tagLength,
  });
}

function parse(stored) {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(String(stored));
  if (!m) return null;
  return {
    params: { memory: +m[1], passes: +m[2], parallelism: +m[3] },
    salt: Buffer.from(m[4], 'base64'),
    hash: Buffer.from(m[5], 'base64'),
  };
}
