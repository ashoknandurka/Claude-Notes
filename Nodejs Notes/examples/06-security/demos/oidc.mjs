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
