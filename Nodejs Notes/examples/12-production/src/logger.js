// file: src/logger.js
// JSON lines to stdout; the platform collects them (section 12.7). Chapter 9.11 covers fields, levels and cost.
import pino from 'pino';

export function createLogger(config, destination) {
  return pino({
    level: config.logLevel,
    base: { service: 'shop-api', version: config.build.version },   // every line says which release wrote it
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.token'], censor: '[redacted]' },
  }, destination);
}
