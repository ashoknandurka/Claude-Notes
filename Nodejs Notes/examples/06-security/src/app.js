// file: src/app.js
import cookieParser from 'cookie-parser';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '#lib/errors';
import { authenticate as makeAuthenticate } from '#middleware/authenticate';
import { errorHandler, notFoundHandler } from '#middleware/errors';
import { createLoginThrottle } from '#middleware/login-throttle';
import { requireTrustedOrigin } from '#middleware/same-origin';
import { corsPolicy, securityHeaders } from '#middleware/security';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createRefreshTokensRepository } from './modules/auth/refresh-tokens.repository.js';
import { createUsersRepository } from './modules/auth/users.repository.js';
import { createOrdersRepository, createOrdersRouter } from './modules/orders/orders.routes.js';

export function createApp({
  config, users = createUsersRepository(), refreshTokens = createRefreshTokensRepository(),
  orders = createOrdersRepository(), throttle = createLoginThrottle(), authRequestsPerMinute = 20, log, now,
}) {
  const app = express();
  const auth = createAuthService({ users, refreshTokens, config, now });
  const authenticate = makeAuthenticate(config);

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(securityHeaders());
  app.use(corsPolicy(config.CORS_ORIGINS));
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  // Per-IP limit on all auth routes; the per-account throttle is inside /login.
  const authLimiter = rateLimit({
    windowMs: 60_000, limit: authRequestsPerMinute, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (req, res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests')),
  });
  app.use('/auth', authLimiter, createAuthRouter({
    auth, throttle, config, authenticate, requireTrustedOrigin: requireTrustedOrigin(config.CORS_ORIGINS),
  }));
  app.use('/orders', createOrdersRouter({ orders, authenticate }));

  app.use(notFoundHandler);
  app.use(errorHandler({ log }));
  return app;
}
