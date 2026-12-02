// file: src/middleware/rate-limit.js
import { rateLimit } from 'express-rate-limit';
import { AppError } from '#lib/errors';

export function createRateLimiter({ limit, windowMs = 60_000, store } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',              // RateLimit and RateLimit-Policy headers
    legacyHeaders: false,
    store,                                   // default: memory, one counter per process
    handler: (req, res, next, options) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests, try again later'));
    },
  });
}
