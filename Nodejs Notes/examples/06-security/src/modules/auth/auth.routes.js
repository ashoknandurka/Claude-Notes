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
