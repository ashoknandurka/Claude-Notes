// file: src/config.js
import { z } from 'zod';
import { wholeNumber } from '#lib/schemas';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: wholeNumber().pipe(z.number().max(65535)).default(3000),
  // Number of proxies in front of the app (load balancer = 1). 0 = connect directly.
  TRUST_PROXY: wholeNumber().default(0),
  UPLOADS_DIR: z.string().min(1).default('./uploads'),
  RATE_LIMIT_PER_MINUTE: wholeNumber().pipe(z.number().positive()).default(100),
});

export function loadConfig(env = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  return Object.freeze(result.data);
}
