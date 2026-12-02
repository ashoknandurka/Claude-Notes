// file: src/logger.js
import pino from 'pino';
import { requestContext } from './context.js';

// Structured JSON logs to stdout. The platform (Docker, Kubernetes, a log agent) collects and ships them.
export function createLogger({ level = process.env.LOG_LEVEL ?? 'info', destination } = {}) {
  return pino({
    level,
    base: { service: 'shop-api' },                     // pid and hostname are added by the platform anyway
    timestamp: pino.stdTimeFunctions.isoTime,
    // Every line written during a request carries its request id (chapter 4.14).
    mixin: () => { const id = requestContext.getStore()?.requestId; return id ? { requestId: id } : {}; },
    // Remove secrets and personal data wherever they appear.
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', '*.password', '*.token', '*.cardNumber'],
      censor: '[redacted]',
    },
    // pino serializes the `err` key as { type, message, stack } by default. JSON.stringify(err) would give {}.
  }, destination);
}
