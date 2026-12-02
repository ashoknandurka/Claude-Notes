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
