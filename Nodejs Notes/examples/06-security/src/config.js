// file: src/config.js
import { z } from 'zod';

const wholeNumber = () => z.string().trim().regex(/^\d+$/).transform(Number);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: wholeNumber().default(3000),
  TRUST_PROXY: wholeNumber().default(0),
  // A secret is required, and must be long enough to resist guessing.
  ACCESS_TOKEN_SECRET: z.string().min(43, 'must be at least 32 bytes (43 base64url characters)'),
  CORS_ORIGINS: z.string().default('')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
});

export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Name the variables that are wrong, but never print their values.
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  const config = result.data;
  return Object.freeze({
    ...config,
    accessTokenKey: new TextEncoder().encode(config.ACCESS_TOKEN_SECRET),
    secureCookies: config.NODE_ENV === 'production',
    // Hide secrets when the config object is logged or inspected.
    toJSON: () => ({ ...config, ACCESS_TOKEN_SECRET: '[redacted]' }),
    [Symbol.for('nodejs.util.inspect.custom')]: () => ({ ...config, ACCESS_TOKEN_SECRET: '[redacted]' }),
  });
}
