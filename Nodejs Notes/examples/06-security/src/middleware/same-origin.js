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
