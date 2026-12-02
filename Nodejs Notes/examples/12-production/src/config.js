// file: src/config.js
// All configuration comes from environment variables, is validated once at startup, and is then read from a frozen object.
// A missing or invalid value stops the process before it accepts traffic, with every problem listed at once.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];
const DEV_JWT_SECRET = 'dev-only-secret-at-least-32-characters-long';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(logLevels).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
  CORS_ORIGINS: z.string().default('')
    .transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean))
    .pipe(z.array(z.url())),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),          // load balancers in front of the app (section 12.8)
  READINESS_DELAY_MS: z.coerce.number().int().min(0).default(5_000),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1_000).default(25_000),
  APP_VERSION: z.string().default('dev'),                           // set at image build time (section 12.4)
  GIT_SHA: z.string().default('unknown'),
}).superRefine((c, ctx) => {
  // Development may fall back to local defaults; production must be told everything explicitly.
  if (c.NODE_ENV !== 'production') return;
  for (const key of ['DATABASE_URL', 'JWT_SECRET']) {
    if (c[key] === undefined) ctx.addIssue({ code: 'custom', path: [key], message: 'is required in production' });
  }
  if (c.JWT_SECRET === DEV_JWT_SECRET) ctx.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'is the development secret' });
});

export class ConfigError extends Error {
  constructor(problems) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

// Two clean-ups before validation:
// 1. An empty string means "not set". Otherwise z.coerce.number() turns PORT= into 0 (the bug from chapter 1).
// 2. KEY_FILE=/run/secrets/key means "read KEY from that file" (Docker and Kubernetes secrets are mounted as files).
function normalize(source, readFile) {
  const env = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === '') continue;
    if (key.endsWith('_FILE')) env[key.slice(0, -5)] = readFile(value).trim();
    else env[key] ??= value;
  }
  return env;
}

export function loadConfig(source = process.env, { readFile = (p) => readFileSync(p, 'utf8') } = {}) {
  let env;
  try {
    env = normalize(source, readFile);
  } catch (err) {
    throw new ConfigError([`cannot read secret file: ${err.message}`]);
  }
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((i) => `${i.path.join('.') || '(root)'} ${i.message}`));
  }
  const c = result.data;
  const isProd = c.NODE_ENV === 'production';
  return deepFreeze({
    env: c.NODE_ENV,
    isProd,
    port: c.PORT,
    logLevel: c.LOG_LEVEL,
    databaseUrl: c.DATABASE_URL ?? 'postgres://shop:shop@localhost:5432/shop',
    jwtSecret: c.JWT_SECRET ?? DEV_JWT_SECRET,
    corsOrigins: c.CORS_ORIGINS,
    trustProxy: c.TRUST_PROXY,
    readinessDelayMs: c.READINESS_DELAY_MS,
    shutdownTimeoutMs: c.SHUTDOWN_TIMEOUT_MS,
    build: { version: c.APP_VERSION, gitSha: c.GIT_SHA },
  });
}

// Safe to log at startup: shows what the process is running with, without the secrets.
export function describeConfig(config) {
  const url = new URL(config.databaseUrl);
  if (url.password) url.password = '***';
  return { ...config, databaseUrl: url.toString(), jwtSecret: '[redacted]' };
}

function deepFreeze(obj) {
  for (const value of Object.values(obj)) if (typeof value === 'object' && value !== null) deepFreeze(value);
  return Object.freeze(obj);
}
