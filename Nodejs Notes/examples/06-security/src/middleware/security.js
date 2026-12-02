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
