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
