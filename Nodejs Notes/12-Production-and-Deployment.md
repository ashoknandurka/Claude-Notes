# Chapter 12 — Production and Deployment

> **Goal:** take a working Node.js API to production and keep it healthy there: configuration per environment, a small and
> hardened Docker image, a CI/CD pipeline, process supervision, deployments without downtime, and the tools to find out what went
> wrong when something does.
>
> **Prerequisites:** [chapter 9](09-Performance-and-Scalability.md) (health checks, graceful shutdown, logging, monitoring) and
> [chapter 10](10-Testing-and-Code-Quality.md) (the tests CI runs). This chapter links to those sections instead of repeating them.
>
> **Code:** [examples/12-production/](examples/12-production/), with Express 5.3.0, pino 10.4.0 and Zod 4.6.7 pinned. `sh run-all.sh`
> runs the tests and the configuration demos (identical on Node 24 and 26). `sh demos/docker-all.sh` runs the Docker demos on the host:
> image comparison, signals, Compose, deployments under load, troubleshooting. They were run on Docker 24.0.6.

---

## Table of contents

- [12.1 Environment configuration](#121-environment-configuration)
- [12.2 Development vs production environments](#122-development-vs-production-environments)
- [12.3 Docker fundamentals for Node.js](#123-docker-fundamentals-for-nodejs)
- [12.4 CI/CD basics](#124-cicd-basics)
- [12.5 Process management](#125-process-management)
- [12.6 Deployment strategies](#126-deployment-strategies)
- [12.7 Logging and monitoring in production](#127-logging-and-monitoring-in-production)
- [12.8 Application security in production](#128-application-security-in-production)
- [12.9 Graceful shutdown on real platforms](#129-graceful-shutdown-on-real-platforms)
- [12.10 Production troubleshooting](#1210-production-troubleshooting)
- [Best practices](#best-practices)
- [Common mistakes](#common-mistakes)
- [Key takeaways](#key-takeaways)
- [Practical exercises](#practical-exercises)
- [Related files](#related-files)
- [Sources](#sources)

---

## 12.1 Environment configuration

### Introduction

**Configuration** is everything that differs between deployments of the same code: ports, database URLs, secrets, log levels, feature
switches. The rule from the [Twelve-Factor App](https://12factor.net/config): keep it **out of the code**, in the **environment**. One
image then runs unchanged in staging and production; only its environment differs.

Earlier chapters covered the basics: environment variables are always strings ([section 1.6](01-NodeJS-Fundamentals.md#environment-variables)),
validate them with a schema ([section 5](05-Express-and-API-Development.md#validating-configuration)), and never print secrets
([section 6.15](06-Authentication-and-Security.md#615-secure-environment-variable-management)). This section adds what production needs.

### Why it matters

Configuration errors are a top cause of failed deploys, and they fail in the worst way: late. A typo in `DATABASE_URL` that is read only
when the first query runs turns into a 500 for the first customer, not a failed start. Validating everything at startup turns it into
a deploy that never becomes healthy, which the platform catches and rolls back.

### How it works

```mermaid
flowchart LR
    A["Platform<br/>env vars, secret files"] --> B["normalize<br/>'' = unset, KEY_FILE → KEY"]
    B --> C["validate<br/>types, ranges"]
    C --> D["environment rules<br/>production needs secrets"]
    D --> E["frozen config object"]
    C -- invalid --> X["print all problems<br/>exit 78"]
    D -- invalid --> X
```

[src/config.js](examples/12-production/src/config.js):

```js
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
```

Line by line:

- **Empty means unset.** `PORT=` in a Compose file or a Kubernetes manifest arrives as `''`. `z.coerce.number()` turns `''` into `0`,
  the same bug chapter 1 found. Dropping empty strings first lets the default apply.
- **`KEY_FILE` reads a secret from a file.** Docker Compose, Docker Swarm, Kubernetes and systemd deliver secrets as files. The
  `_FILE` convention (used by the official Postgres and MySQL images) lets the same code accept either form.
- **Rules per environment.** Development may fall back to a local database and a development secret, so `npm run dev` works with no
  setup. Production must be told everything, and refuses the development secret if someone copies it.
- **`deepFreeze`.** Nothing can change configuration at runtime; `Object.freeze` alone would leave `config.build` writable (a test caught
  this).
- **`describeConfig`** is what the startup log prints: what the process is really running with, minus the secrets.

What a bad deploy looks like, from [run-all.sh](examples/12-production/run-all.sh):

```text
$ NODE_ENV=production PORT=eighty LOG_LEVEL=loud node src/server.js
Invalid configuration:
  - PORT Invalid input: expected number, received NaN
  - LOG_LEVEL Invalid option: expected one of "fatal"|"error"|"warn"|"info"|"debug"|"trace"|"silent"
[exit 78]

$ NODE_ENV=production node src/server.js
Invalid configuration:
  - DATABASE_URL is required in production
  - JWT_SECRET is required in production
[exit 78]
```

**A detail the test exposed.** The first run says nothing about the missing `DATABASE_URL`. Zod runs `superRefine` only on an object
whose fields already have valid types, so "every problem at once" is really "every problem of each kind at once". Fixing the types
reveals the second list on the next start. The test now states this behaviour instead of a wrong assumption.

**Exit code 78** (`EX_CONFIG` from BSD's `sysexits.h`) makes "bad configuration" easy to tell apart from a crash (exit 1) in a restart
loop, and lets systemd stop restarting ([section 12.5](#125-process-management)).

### Build time vs run time

```text
┌────────────┬───────────────────┬───────────────────────────────────┐
│ Kind       │ Example           │ Where it is set                   │
╞════════════╪═══════════════════╪═══════════════════════════════════╡
│ Build-time │ Node version,     │ Dockerfile ARG, from CI. Baked    │
│            │ APP_VERSION,      │ into the image; the same for      │
│            │ GIT_SHA           │ every environment                 │
├────────────┼───────────────────┼───────────────────────────────────┤
│ Run-time   │ PORT,             │ The platform, per environment     │
│            │ DATABASE_URL,     │                                   │
│            │ LOG_LEVEL         │                                   │
├────────────┼───────────────────┼───────────────────────────────────┤
│ Secret     │ JWT_SECRET,       │ A secret store, delivered at run  │
│            │ database password │ time as a file or variable. Never │
│            │                   │ at build time                     │
└────────────┴───────────────────┴───────────────────────────────────┘
```

Build arguments are **visible to anyone with the image**:

```text
$ docker history --no-trunc shop-api:1.4.0 --format '{{.CreatedBy}}' | grep GIT_SHA
/bin/sh -c #(nop)  ENV APP_VERSION=1.4.0 GIT_SHA=abc1234
```

A commit hash is fine there. A secret passed with `--build-arg` would be readable in the same way, by anyone who can pull the image.

### Where configuration lives

```text
┌─────────────┬────────────────────────────┬─────────────────────────┐
│ Environment │ Non-secret values          │ Secrets                 │
╞═════════════╪════════════════════════════╪═════════════════════════╡
│ Local       │ .env (git-ignored), loaded │ .env, with development  │
│             │ with node                  │ values only             │
│             │ --env-file-if-exists=.env; │                         │
│             │ .env.example committed     │                         │
├─────────────┼────────────────────────────┼─────────────────────────┤
│ CI          │ Workflow file              │ CI secret store, scoped │
│             │                            │ to an environment       │
├─────────────┼────────────────────────────┼─────────────────────────┤
│ Staging,    │ Deployment manifest or     │ Secret manager (Vault,  │
│ production  │ Compose file, in version   │ AWS Secrets Manager,    │
│             │ control                    │ GCP Secret Manager),    │
│             │                            │ mounted as files        │
└─────────────┴────────────────────────────┴─────────────────────────┘
```

---

## 12.2 Development vs production environments

### Introduction

The same code runs in several **environments**: development (your laptop), test (CI), staging (production-like, for final checks) and
production. They should differ **only in configuration**, as little as possible.

### Why it matters

Every difference is a place where "works on staging" can break in production. Dev/prod parity is factor X of the Twelve-Factor App:
same backing services (Postgres locally, not SQLite), same Node version, same image.

### What `NODE_ENV` really does

`NODE_ENV` is a convention, not a Node feature: Node itself ignores it. Libraries read it, and **each library decides what it means**.
Express's built-in error handler (used when you have no error middleware of your own) is the important case.
[demos/express-default-errors.mjs](examples/12-production/demos/express-default-errors.mjs):

```js
// file: demos/express-default-errors.mjs
// Express's built-in error handler, with no custom handler installed. Does NODE_ENV change what a client sees?
import express from 'express';

const app = express();
app.get('/boom', () => { throw new Error('connect ECONNREFUSED 10.0.3.7:5432'); });
const server = app.listen(0);
await new Promise((r) => server.once('listening', r));
const res = await fetch(`http://127.0.0.1:${server.address().port}/boom`);
const body = await res.text();
console.log(`NODE_ENV=${process.env.NODE_ENV ?? '(unset)'}  status=${res.status}  bytes=${body.length}`);
console.log('  ' + body.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150));
server.close();
```

```text
NODE_ENV=(unset)  status=500  bytes=916
  Error Error: connect ECONNREFUSED 10.0.3.7:5432 at file:///app/demos/express-default-errors.mjs:6:32 at Layer.handleRequest (/app/node_modules/router/
NODE_ENV=production  status=500  bytes=148
  Error Internal Server Error
NODE_ENV=Production  status=500  bytes=916
  Error Error: connect ECONNREFUSED 10.0.3.7:5432 at file:///app/demos/express-default-errors.mjs:6:32 at Layer.handleRequest (/app/node_modules/router/
```

- **Unset means development.** A production container started without `NODE_ENV` sends **internal IP addresses, file paths and the
  stack** to anyone who triggers an error.
- **`Production` is not `production`.** The comparison is exact. This is why [config.js](examples/12-production/src/config.js) validates
  `NODE_ENV` with an enum, and why the [Dockerfile](examples/12-production/Dockerfile) sets `ENV NODE_ENV=production`.
- **Do not depend on it.** The app's own error handler ([src/app.js](examples/12-production/src/app.js)) decides from validated
  configuration, and tests check both modes.

`NODE_ENV=production` also means "production dependencies only" to npm and enables caching in some view engines. It should **not** be the
switch for behaviour like "use the sandbox payment provider"; that is its own setting (`PAYMENT_MODE=sandbox`), so staging can run with
`NODE_ENV=production` and still not charge real cards.

### Comparison

```text
┌───────────────┬───────────────────────────┬────────────────────────┐
│ Concern       │ Development               │ Production             │
╞═══════════════╪═══════════════════════════╪════════════════════════╡
│ Start command │ npm run dev: node --watch │ node src/server.js, as │
│               │ --env-file-if-exists=.env │ PID 1 or under a       │
│               │                           │ supervisor             │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Configuration │ .env file, defaults       │ Platform variables and │
│               │ allowed                   │ secret files,          │
│               │                           │ everything explicit    │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Errors to     │ Message (and stack, if    │ Generic message plus a │
│ clients       │ you choose)               │ request id             │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Logs          │ pino-pretty, level debug  │ JSON to stdout, level  │
│               │                           │ info                   │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Dependencies  │ All, including            │ npm ci --omit=dev      │
│               │ devDependencies           │                        │
├───────────────┼───────────────────────────┼────────────────────────┤
│ Source code   │ Editable, mounted         │ Read-only, owned by    │
│               │                           │ root, in the image     │
├───────────────┼───────────────────────────┼────────────────────────┤
│ TypeScript    │ Run .ts directly (type    │ Compiled JavaScript,   │
│               │ stripping)                │ or stripping with the  │
│               │                           │ same Node version      │
│               │                           │ (chapter 11)           │
└───────────────┴───────────────────────────┴────────────────────────┘
```

---

## 12.3 Docker fundamentals for Node.js

### Introduction

A **container image** is a read-only filesystem plus metadata (start command, user, environment), built in **layers** from a
`Dockerfile`. A **container** is a running process using that filesystem, isolated by the kernel (namespaces) and limited in resources
(cgroups). It is not a virtual machine: there is one kernel, and the container is a process on it.

### Why it matters

The image is the unit of deployment: the exact bytes that passed CI run in staging and then production. "Works on my machine" becomes
"works in this image".

### How layers and the cache work

Each instruction makes a layer. On a rebuild, Docker reuses layers until the first instruction whose inputs changed; everything after
it is rebuilt. So order instructions from **least** to **most** often changed: base image, dependency manifest, `npm ci`, source code,
build metadata.

### Code example: a production Dockerfile

[Dockerfile](examples/12-production/Dockerfile):

```dockerfile
# file: Dockerfile
# Multi-stage build: install production dependencies in one stage, copy only what runs into the final one.
# Build: docker build -t shop-api:1.4.0 --build-arg APP_VERSION=1.4.0 --build-arg GIT_SHA=$(git rev-parse --short HEAD) .

ARG NODE_VERSION=26.14.0
FROM node:${NODE_VERSION}-bookworm-slim AS base
WORKDIR /app

# Stage 1: production dependencies only. Copying the two package files first means this layer is rebuilt
# only when dependencies change, not on every source edit.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# Stage 2: what actually runs. No compilers, no dev dependencies, no tests, no .git.
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
# Last, because they change on every build and would otherwise invalidate the layers above.
ARG APP_VERSION=dev
ARG GIT_SHA=unknown
ENV APP_VERSION=${APP_VERSION} GIT_SHA=${GIT_SHA}
# The files above belong to root; the process runs as the unprivileged "node" user (uid 1000) and cannot change them.
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Exec form: node is PID 1 and receives SIGTERM itself. See section 12.5 for what "npm start" and the shell form do.
CMD ["node", "src/server.js"]
```

- **Multi-stage.** The `deps` stage installs; `runtime` copies only `node_modules`, `package.json` and `src`. Anything a build step
  needs (compilers, the TypeScript compiler, dev dependencies) stays in an earlier stage.
- **Pinned base image.** `26.14.0-bookworm-slim`, not `latest` or `26`. For full reproducibility, pin the digest as well:
  `node:26.14.0-bookworm-slim@sha256:…`, and let a bot (Dependabot, Renovate) propose updates.
- **`npm ci`**, not `npm install`: installs exactly the lock file, fails if it does not match `package.json`.
- **`USER node`**: the official images include an unprivileged `node` user (uid 1000).
- **`HEALTHCHECK`** uses `fetch`, built into Node. No `curl` needed in the image.
- **Exec-form `CMD`**: see [section 12.5](#125-process-management), where the alternatives are measured.

[.dockerignore](examples/12-production/.dockerignore) keeps `node_modules`, `.env`, `.git` and tests out of the **build context**, the
files sent to the builder. Without it, a local `node_modules` built for your OS can be copied into a Linux image, and `.env` can end up
in a layer.

**BuildKit cache mounts.** With BuildKit (the default builder since Docker 23), `RUN --mount=type=cache,target=/root/.npm npm ci …`
keeps npm's download cache between builds. This machine's Docker has no buildx plugin, so the examples use the classic builder; the
cache mount is not in the tested Dockerfile.

### The naive image, measured

[Dockerfile.naive](examples/12-production/Dockerfile.naive) is the common first attempt: `FROM node:26`, `COPY . .`, `npm install`,
`CMD npm start`. [demos/docker-image.sh](examples/12-production/demos/docker-image.sh) builds both and compares:

```text
== image sizes
shop-api:naive  1.28GB
shop-api:1.4.0  258MB
== what is inside /app
naive: .dockerignore .env.example .gitignore eslint.config.js node_modules package-lock.json package.json run-all.sh src
       node_modules packages: 190
1.4.0: node_modules package.json src
       node_modules packages: 81
== who runs the process
naive: uid=0(root) gid=0(root) groups=0(root)
1.4.0: uid=1000(node) gid=1000(node) groups=1000(node)
== can the process change its own code?
naive: yes, wrote to src/app.js
1.4.0: sh: 1: cannot create /app/src/app.js: Permission denied
```

- **5× smaller.** The full `node:26` image (1.25 GB) includes compilers and build tools; the slim base is 249 MB, and the app adds 9 MB.
- **109 fewer packages**: ESLint, autocannon and their dependencies do not ship. Fewer packages, fewer vulnerabilities to patch.
- **Root vs uid 1000.** A remote-code-execution bug in the naive image runs as root and can rewrite the application.

### Choosing a base image

```text
┌───────────────────────┬──────────┬─────────────────────────────────┐
│ Base                  │ Size     │ Notes                           │
╞═══════════════════════╪══════════╪═════════════════════════════════╡
│ node:26               │ 1.25 GB  │ Full Debian with build tools.   │
│                       │          │ Use for build stages that       │
│                       │          │ compile native modules          │
├───────────────────────┼──────────┼─────────────────────────────────┤
│ node:26-bookworm-slim │ 249 MB   │ Debian, minimal packages,       │
│                       │          │ glibc. The safe default for     │
│                       │          │ running                         │
├───────────────────────┼──────────┼─────────────────────────────────┤
│ node:26-alpine        │ 180 MB   │ musl libc: some native modules  │
│                       │          │ and DNS behaviour differ. Test  │
│                       │          │ before switching                │
├───────────────────────┼──────────┼─────────────────────────────────┤
│ Distroless            │ Smallest │ No shell or package manager:    │
│                       │          │ harder to attack and to debug   │
└───────────────────────┴──────────┴─────────────────────────────────┘
```

### Hardening at run time

```text
== hardened run: read-only filesystem, no capabilities, no privilege escalation
{"version":"1.4.0","gitSha":"abc1234"}
touch: cannot touch '/app/x': Read-only file system
/tmp is writable (tmpfs)
```

`--read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges`: the API runs normally, and an attacker cannot write
anywhere except a memory-backed `/tmp`. [Section 12.8](#128-application-security-in-production) lists the rest.

---

## 12.4 CI/CD basics

### Introduction

**Continuous integration (CI)** checks every change automatically: install, lint, test, on every pull request. **Continuous delivery
(CD)** builds a releasable artifact from every merge and deploys it through environments; **continuous deployment** goes all the way to
production without a human step.

### Why it matters

A pipeline makes releases boring: the same steps every time, an image built once and promoted, and a record of what was deployed when.
Small, frequent deploys are easier to verify and to roll back than large, rare ones.

### How it works

```mermaid
flowchart LR
    PR["Pull request"] --> T["test job<br/>Node 24 and 26:<br/>lint, test, audit"]
    T -- merge to main --> I["image job<br/>build once,<br/>tag sha-3f2a9c1, push"]
    I --> S["deploy staging<br/>same image"]
    S --> G{"approval"}
    G --> P["deploy production<br/>same image"]
```

### Code example: GitHub Actions

[.github/workflows/ci.yml](examples/12-production/.github/workflows/ci.yml) (checked with actionlint 1.7.12; the action versions are
the current major releases as of December 2026):

```yaml
# file: .github/workflows/ci.yml
# On every pull request: lint and test on both supported Node versions.
# On main: build the image once, tag it with the commit, push it, then deploy that exact image.
name: ci

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:                                   # a newer push cancels the older run of the same branch
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

jobs:
  test:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [24, 26]
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: ${{ matrix.node }}
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm test
      - run: npm audit --omit=dev --audit-level=high

  image:
    needs: test
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write                          # push to GitHub Container Registry
    outputs:
      tag: ${{ steps.meta.outputs.version }}
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4
      - uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - id: meta
        uses: docker/metadata-action@v6
        with:
          images: ghcr.io/${{ github.repository }}
          tags: type=sha,format=short          # e.g. sha-3f2a9c1: one tag per commit, never reused
      - uses: docker/build-push-action@v7
        with:
          context: .
          push: true
          tags: ${{ steps.meta.outputs.tags }}
          build-args: |
            APP_VERSION=${{ steps.meta.outputs.version }}
            GIT_SHA=${{ github.sha }}
          cache-from: type=gha
          cache-to: type=gha,mode=max

  deploy-staging:
    needs: image
    runs-on: ubuntu-latest
    environment: staging                       # secrets and protection rules per environment
    steps:
      - run: ./deploy.sh staging "${{ needs.image.outputs.tag }}"   # your platform's deploy command

  deploy-production:
    needs: [image, deploy-staging]
    runs-on: ubuntu-latest
    environment: production                    # configure "required reviewers" here for a manual approval
    steps:
      - run: ./deploy.sh production "${{ needs.image.outputs.tag }}"
```

- **`permissions: contents: read`** at the top: the default token can only read. The image job adds `packages: write` for itself only.
- **Matrix** over the Node versions you support (chapter 10's tests run on both).
- **`npm audit --omit=dev --audit-level=high`** fails the build on known high-severity vulnerabilities in what ships
  ([section 10.12](10-Testing-and-Code-Quality.md#1012-dependency-management) explains how to judge an audit).
- **One tag per commit** (`sha-3f2a9c1`), never reused. `latest` tells you nothing about what is running.
- **Build once, deploy that image.** Staging and production run identical bytes. Rebuilding per environment can pull different
  dependencies or base layers.
- **Environments** (`staging`, `production`) hold their own secrets and can require an approval.
- **`deploy.sh` is a placeholder** for your platform's command: `kubectl set image`, `aws ecs update-service`, `fly deploy`, or SSH to
  a host running Compose.

**Pinning actions.** `@v7` follows the major version. For stricter supply-chain control, pin each action to a full commit SHA
(`actions/checkout@<40-character sha>  # v7.0.1`) and let Dependabot update it; a moved tag then cannot change your pipeline.

### Comparison: CI/CD systems

```text
┌───────────┬──────────────────────────────┬─────────────────────────┐
│ System    │ Strength                     │ Typical use             │
╞═══════════╪══════════════════════════════╪═════════════════════════╡
│ GitHub    │ In the repository; large     │ Projects hosted on      │
│ Actions   │ marketplace of actions       │ GitHub                  │
├───────────┼──────────────────────────────┼─────────────────────────┤
│ GitLab CI │ Built into GitLab, strong    │ Projects hosted on      │
│           │ environments and registry    │ GitLab, self-hosted     │
│           │                              │ setups                  │
├───────────┼──────────────────────────────┼─────────────────────────┤
│ Jenkins   │ Fully self-hosted, endless   │ Existing enterprise     │
│           │ plugins                      │ installations           │
├───────────┼──────────────────────────────┼─────────────────────────┤
│ CircleCI, │ Fast runners, good caching   │ Teams wanting a         │
│ Buildkite │                              │ dedicated CI service    │
├───────────┼──────────────────────────────┼─────────────────────────┤
│ Argo CD,  │ GitOps: the cluster pulls    │ Kubernetes deployments  │
│ Flux      │ desired state from Git       │                         │
└───────────┴──────────────────────────────┴─────────────────────────┘
```

---

## 12.5 Process management

### Introduction

A production process needs a **supervisor**: something that starts it, restarts it after a crash, stops it cleanly, limits its
resources and collects its output. In containers that is the container runtime and the orchestrator; on a plain server it is systemd
(or PM2).

### Why it matters

Node exits on an unhandled error by design (chapter 1). That is safe only if something restarts it. And "stops it cleanly" depends on
the **SIGTERM** signal reaching your code, which, in a container, depends on how the container starts the process.

### How signals reach Node in a container

```mermaid
flowchart TD
    S["docker stop / Kubernetes<br/>SIGTERM to PID 1"] --> A{"what is PID 1?"}
    A -- "node (exec form CMD)" --> N["node runs its SIGTERM handler<br/>graceful shutdown"]
    A -- "sh -c (shell form CMD)" --> SH["sh does not forward it<br/>node never sees it"]
    A -- "npm start" --> NPM["npm signals its child sh<br/>sh does not forward; npm exits"]
    A -- "tini (--init)" --> T["tini forwards it to node"]
    SH --> K["after 10 s: SIGKILL<br/>exit 137, requests cut off"]
```

PID 1 is special in Linux: the kernel **does not apply default signal actions** to it. A process with no SIGTERM handler normally dies
from SIGTERM; as PID 1 it ignores it.

### Measured: how the CMD form decides whether `docker stop` is graceful

[demos/docker-signals.sh](examples/12-production/demos/docker-signals.sh) starts the same image seven ways and runs `docker stop`:

```text
How the container starts         PID 1 is                 stop  exit app shutdown
CMD ["node","src/server.js"]     node src/server.js       0.7s  0    complete
CMD node src/server.js           sh -c node src/server.  10.2s  137  none
CMD node src/server.js && ...    sh -c node src/server.  10.2s  137  none
CMD npm start                    npm start                9.0s  1    none
CMD node --run start             node --run start        10.3s  137  none
no handler, node as PID 1        node -e require("http"  10.3s  137  none
no handler, docker run --init    /sbin/docker-init -- d   0.2s  143  none
```

- **Exec form** is the only graceful row: Node is PID 1, receives SIGTERM, finishes requests and exits 0.
- **Shell form** puts `sh` (dash on Debian) at PID 1. Dash does not forward the signal and, unlike bash, does not replace itself with
  the single command. Ten seconds later Docker sends SIGKILL.
- **`npm start` is the subtle one.** `npm` runs the script through `sh -c`, signals that `sh`, and exits with code 1. The container
  ends when PID 1 exits, killing Node **before its shutdown starts**. The stop time varies: 9 s in this run, 0.8 to 1.4 s in five
  others, which can look like a fast, clean stop. The app's shutdown never ran in any of them. npm also prints an error and writes a log file to `~/.npm` on every stop.
- **`node --run`** (Node's faster script runner) does not forward signals either.
- **No handler + `--init`**: tini forwards SIGTERM, Node dies of the default action (143). Fast, but not graceful; tini fixes delivery,
  not your shutdown code.

Use exec form and handle SIGTERM in code ([src/server.js](examples/12-production/src/server.js)). Add `--init` (or `init: true` in
Compose) when the app spawns child processes: tini also reaps zombie processes, which Node as PID 1 does not.

### Restart policies

```text
== 3. Restart policy: a crash loop is visible in RestartCount
status=exited restarts=3 exit=78
      4 Invalid configuration:
      4   - DATABASE_URL is required in production
      4   - JWT_SECRET is required in production
```

`--restart on-failure:3` restarted the misconfigured container three times, then gave up. Kubernetes shows the same situation as
`CrashLoopBackOff` with a growing delay. Restarting fixes crashes caused by bad luck (a leak, a rare bug); it never fixes bad
configuration, which is why the exit code is distinct.

### Without containers: systemd

[deploy/shop-api.service](examples/12-production/deploy/shop-api.service) (checked with `systemd-analyze verify` on systemd 249):

```ini
# file: deploy/shop-api.service    Running without containers: systemd supervises the process.
# Install: sudo cp deploy/shop-api.service /etc/systemd/system/ && sudo systemctl enable --now shop-api
[Unit]
Description=Shop API (Node.js)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=shop
WorkingDirectory=/opt/shop-api/current
ExecStart=/usr/bin/node src/server.js
Environment=NODE_ENV=production PORT=3000
EnvironmentFile=/etc/shop-api/env
# Secrets as files in /run/credentials/<unit>/, readable only by this service (systemd 250+ also offers %d for that path):
LoadCredential=jwt_secret:/etc/shop-api/jwt_secret
Environment=JWT_SECRET_FILE=/run/credentials/shop-api.service/jwt_secret
Restart=on-failure
RestartSec=2
# Stop restarting on an invalid configuration (exit 78): restarting will not fix it.
RestartPreventExitStatus=78
KillSignal=SIGTERM
TimeoutStopSec=30
MemoryMax=512M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

- **`RestartPreventExitStatus=78`** stops the restart loop for bad configuration.
- **`LoadCredential`** delivers the secret as a file only this service can read; the app reads it through `JWT_SECRET_FILE`.
  The `%d` shortcut for the credentials folder needs systemd 250+; systemd 249 rejected it, so the full path is written out.
- **`ProtectSystem=strict`, `NoNewPrivileges`** are the systemd equivalents of the container hardening flags.

### Comparison: process managers

```text
┌─────────────┬──────────┬───────────────────┬───────────────────────┐
│ Tool        │ Restarts │ Several processes │ Fits                  │
╞═════════════╪══════════╪═══════════════════╪═══════════════════════╡
│ Docker /    │ restart: │ Run more          │ Single hosts          │
│ Compose     │ policy   │ containers        │                       │
├─────────────┼──────────┼───────────────────┼───────────────────────┤
│ Kubernetes, │ Always   │ Replicas,         │ Most production       │
│ ECS, Cloud  │          │ autoscaling       │ systems               │
│ Run         │          │                   │                       │
├─────────────┼──────────┼───────────────────┼───────────────────────┤
│ systemd     │ Restart= │ One unit per      │ Plain Linux servers   │
│             │          │ instance, or      │                       │
│             │          │ templates         │                       │
├─────────────┼──────────┼───────────────────┼───────────────────────┤
│ PM2         │ Yes      │ cluster mode      │ Servers without       │
│             │          │                   │ containers; avoid     │
│             │          │                   │ inside containers     │
├─────────────┼──────────┼───────────────────┼───────────────────────┤
│ Node's      │ Your     │ Forked workers    │ Rarely: prefer more   │
│ cluster     │ code     │                   │ containers (section   │
│ module      │          │                   │ 3.8)                  │
└─────────────┴──────────┴───────────────────┴───────────────────────┘
```

In containers, run **one Node process per container** and scale by adding containers. A process manager inside a container hides crashes
from the orchestrator and duplicates its job. See [section 3.8](03-NodeJS-Internals.md#real-world-usage-do-you-need-cluster) and
[section 9.7](09-Performance-and-Scalability.md#97-clustering-caching-and-connection-pooling-at-scale).

---

## 12.6 Deployment strategies

### Introduction

A **deployment strategy** decides how the old version is replaced by the new one: all at once, gradually, or side by side.

### Why it matters

The strategy decides whether users see errors during a deploy, how fast you can roll back, and how much extra capacity a deploy needs.

### Measured: recreate vs blue-green under load

[demos/deploy.sh](examples/12-production/demos/deploy.sh) deploys v1.5.0 over v1.4.0 while 20 clients send requests through nginx:

```sh
#!/bin/sh
# file: demos/deploy.sh    Deploys v1.5.0 over v1.4.0 while 20 clients send requests, two ways. Run from 12-production/.
set -e
DOCKER_BUILDKIT=0 docker build -q -t shop-api:1.5.0 --build-arg APP_VERSION=1.5.0 . >/dev/null 2>&1
env='-e DATABASE_URL=postgres://u:p@db/shop -e JWT_SECRET=0123456789abcdef0123456789abcdef -e LOG_LEVEL=warn -e READINESS_DELAY_MS=0'
cleanup() { docker rm -f lb blue green >/dev/null 2>&1 || true; docker network rm deploynet >/dev/null 2>&1 || true; }
app() { docker run -d --name "$1" --network deploynet $env "shop-api:$2" >/dev/null; }
wait_ready() { until docker exec "$1" node -e "fetch('http://127.0.0.1:3000/readyz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))" 2>/dev/null; do sleep 0.2; done; }
live() { docker exec lb sh -c "echo 'set \$live $1;' > /etc/nginx/live.conf && nginx -s reload 2>/dev/null"; }

start_v1() {
  cleanup; docker network create deploynet >/dev/null
  app blue 1.4.0; wait_ready blue
  docker run -d --name lb --network deploynet -v "$PWD/deploy/nginx.conf:/etc/nginx/nginx.conf:ro" nginx:1.29-alpine \
    sh -c "echo 'set \$live blue;' > /etc/nginx/live.conf && exec nginx -g 'daemon off;'" >/dev/null
  sleep 1
}
load() {  # 20 connections for 10 s, in the background; prints totals when done
  docker run --rm --network deploynet -v "$PWD:/app" -w /app node:26-bookworm-slim \
    node node_modules/autocannon/autocannon.js -c 20 -d 10 -j http://lb/products 2>/dev/null |
    node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=JSON.parse(s);console.log('   requests '+r.requests.total+', failed '+(r.non2xx+r.errors)+' ('+r.non2xx+' non-2xx, '+r.errors+' errors)')})" &
}
version() { docker run --rm --network deploynet node:26-bookworm-slim node -e "fetch('http://lb/version').then(r => r.json()).then(v => console.log('   live version now:', v.version))"; }

echo "== Recreate: stop the old version, then start the new one"
start_v1; load; sleep 3
docker stop blue >/dev/null; docker rm blue >/dev/null
app blue 1.5.0                                     # same name, new version
wait; version

echo "== Blue-green: start green next to blue, switch the load balancer, then stop blue"
start_v1; load; sleep 3
app green 1.5.0; wait_ready green                  # nothing reaches green until it is ready
live green                                         # nginx reload: new requests go to green, old workers finish theirs
sleep 1; docker stop blue >/dev/null               # graceful: blue finishes anything still in flight
wait; version
cleanup
```

[deploy/nginx.conf](examples/12-production/deploy/nginx.conf):

```nginx
# file: deploy/nginx.conf    The load balancer for demos/deploy.sh. Which color is live is in /etc/nginx/live.conf.
events {}
http {
  access_log off;
  resolver 127.0.0.11 valid=1s ipv6=off;     # Docker's DNS; re-resolve names so a replaced container is found
  server {
    listen 80;
    location / {
      include /etc/nginx/live.conf;           # one line: set $live blue;   or   set $live green;
      proxy_pass http://$live:3000;
    }
  }
}
```

```text
== Recreate: stop the old version, then start the new one
   requests 16381, failed 1404 (1404 non-2xx, 0 errors)
   live version now: 1.5.0
== Blue-green: start green next to blue, switch the load balancer, then stop blue
   requests 23789, failed 0 (0 non-2xx, 0 errors)
   live version now: 1.5.0
```

- **Recreate** failed 1,404 requests in this run (2,435 in an earlier one): nginx answered 502 for every request between the old
  container stopping and the new one listening. The old version's shutdown was graceful; the gap is the strategy, not the code.
- **Blue-green** failed none. Green was ready before it received traffic; `nginx -s reload` starts new workers on the new
  configuration while old workers finish their requests; blue's graceful shutdown finished anything still in flight.
- **Throughput was also higher** (23,789 vs 16,381 requests): no time lost to errors and reconnects.

### The strategies

```text
┌────────────┬────────────────────┬──────────┬───────────┬───────────┐
│ Strategy   │ How                │ Downtime │ Rollback  │ Extra     │
│            │                    │          │           │ capacity  │
╞════════════╪════════════════════╪══════════╪═══════════╪═══════════╡
│ Recreate   │ Stop all old,      │ Yes      │ Redeploy  │ None      │
│            │ start all new      │          │ old: slow │           │
├────────────┼────────────────────┼──────────┼───────────┼───────────┤
│ Rolling    │ Replace instances  │ No       │ Roll      │ One or    │
│            │ a few at a time;   │          │ forward   │ two       │
│            │ each new one must  │          │ or back   │ instances │
│            │ pass readiness     │          │ gradually │           │
├────────────┼────────────────────┼──────────┼───────────┼───────────┤
│ Blue-green │ Full new set       │ No       │ Switch    │ Double,   │
│            │ beside the old;    │          │ back:     │ briefly   │
│            │ switch traffic at  │          │ seconds   │           │
│            │ once               │          │           │           │
├────────────┼────────────────────┼──────────┼───────────┼───────────┤
│ Canary     │ Send 1%, then 10%, │ No       │ Send 0%:  │ Small     │
│            │ ... of traffic to  │          │ seconds   │           │
│            │ the new version;   │          │           │           │
│            │ watch metrics      │          │           │           │
├────────────┼────────────────────┼──────────┼───────────┼───────────┤
│ Feature    │ Deploy code        │ No       │ Turn the  │ None      │
│ flags      │ switched off; turn │          │ flag off  │           │
│            │ on per user or     │          │           │           │
│            │ percentage         │          │           │           │
└────────────┴────────────────────┴──────────┴───────────┴───────────┘
```

Kubernetes Deployments do **rolling** updates by default (`maxSurge`, `maxUnavailable`). Blue-green and canary are usually done by the
load balancer, a service mesh, or a tool such as Argo Rollouts. Recreate is acceptable only when a short outage is, or when two versions
cannot run at once.

### Two versions run at the same time

Rolling, blue-green and canary all have a period where **old and new versions serve traffic together**, against the same database,
queues and caches. So:

- **Database changes must be backward compatible**: expand, deploy, then contract over several releases
  ([section 7.9](07-Database-Integration.md#zero-downtime-changes)). Run migrations as a separate step before the new code starts,
  not from every instance at boot.
- **API changes must be additive**: new fields are fine, removed or renamed ones break the old version's clients.
- **Queue messages** written by the new version may be read by the old one: add fields, do not change their meaning.
- **Rollback must be possible**: if the new version wrote data the old one cannot read, rolling back is no longer safe.

### Rollback

Keep the previous image tag at hand and make rollback a single command (deploy `sha-<previous>`). The `/version` endpoint and the
`version` field on every log line ([section 12.7](#127-logging-and-monitoring-in-production)) tell you which version is serving and which
one wrote an error.

---

## 12.7 Logging and monitoring in production

### Introduction

[Section 9.11](09-Performance-and-Scalability.md#911-logging) covers structured logging with pino (fields, levels, redaction, cost) and
[section 9.12](09-Performance-and-Scalability.md#912-monitoring) covers metrics, alerts and tracing. This section is about the
production pipeline around them.

### How it works

```mermaid
flowchart LR
    A["Node app<br/>JSON lines to stdout"] --> B["Container runtime<br/>log driver, rotation"]
    B --> C["Agent<br/>Fluent Bit, Vector, OTel Collector"]
    C --> D["Storage and search<br/>Loki, Elasticsearch, CloudWatch, Datadog"]
    D --> E["Dashboards, alerts"]
```

- **Write to stdout, nothing else.** The app does not manage files, rotation or shipping (Twelve-Factor, factor XI). The platform
  collects stdout from every container the same way.
- **Rotate on the host.** Docker's default `json-file` driver grows **without limit**. [deploy/compose.yaml](examples/12-production/deploy/compose.yaml)
  sets `max-size: 10m, max-file: 5`; Kubernetes rotates container logs itself.
- **Tag every line with the release.** [src/logger.js](examples/12-production/src/logger.js) adds `version` to the base fields:

```js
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
```

  A test checks it ([test/app.test.js](examples/12-production/test/app.test.js)). After a canary starts, "errors by version" shows at a
  glance whether the new release is the problem.
- **Errors carry a request id**, returned to the client in the 500 response, so a support ticket leads straight to the log line.

### What to watch after a deploy

```text
┌─────────────────────┬──────────────┬───────────────────────────────┐
│ Signal              │ Healthy      │ Act when                      │
╞═════════════════════╪══════════════╪═══════════════════════════════╡
│ Error rate (5xx) by │ Same as the  │ New version higher: roll back │
│ version             │ old version  │                               │
├─────────────────────┼──────────────┼───────────────────────────────┤
│ Latency p95/p99 by  │ Same as the  │ Higher: check queries, CPU    │
│ version             │ old version  │                               │
├─────────────────────┼──────────────┼───────────────────────────────┤
│ Restarts, exit      │ 0            │ Any restart after a deploy    │
│ codes               │              │                               │
├─────────────────────┼──────────────┼───────────────────────────────┤
│ Memory (RSS) over   │ Flat after   │ Rising steadily: leak         │
│ hours               │ warm-up      │ (section 9.4)                 │
├─────────────────────┼──────────────┼───────────────────────────────┤
│ Event loop delay    │ Low          │ Rising: blocking work         │
│                     │ milliseconds │ (section 9.2)                 │
├─────────────────────┼──────────────┼───────────────────────────────┤
│ Readiness failures  │ 0            │ Instances flapping in and out │
│                     │              │ of the load balancer          │
└─────────────────────┴──────────────┴───────────────────────────────┘
```

Mark deploys on dashboards (most tools accept a deploy event from CI) so changes in the graphs line up with releases. For tracing across
services, OpenTelemetry's Node SDK instruments http, Express, pg and Redis automatically
([section 9.12](09-Performance-and-Scalability.md#tracing)).

---

## 12.8 Application security in production

### Introduction

Chapter 6 secures the **application** (authentication, injection, headers, secrets in code). Production adds the **environment** it
runs in: the image, the container, the network in front of it, and the pipeline that builds it.

### Why it matters

Most production incidents are not clever exploits. They are a container running as root, a secret in an image layer, a debug endpoint
left open, or a dependency nobody updated.

### Secrets: files beat variables

```text
$ docker run -e JWT_SECRET=0123456789abcdef0123456789abcdef ... shop-api:1.4.0
$ docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' envsec | grep JWT
JWT_SECRET=0123456789abcdef0123456789abcdef
```

An environment variable is visible in `docker inspect` to anyone with Docker access, inherited by every child process, and included in
diagnostic reports ([section 12.10](#1210-production-troubleshooting)). The Compose demo delivers it as a file instead:

```yaml
# file: deploy/compose.yaml    One production-like instance on a single host: docker compose -f deploy/compose.yaml up -d --wait
services:
  api:
    image: shop-api:1.4.0
    restart: unless-stopped                    # restart after a crash or a host reboot
    ports: ['127.0.0.1:3000:3000']             # only reachable through a reverse proxy on this host
    environment:
      DATABASE_URL: postgres://shop@db.internal:5432/shop
      JWT_SECRET_FILE: /run/secrets/jwt_secret # read by src/config.js; the value never appears in `docker inspect`
      TRUST_PROXY: '1'
      LOG_LEVEL: info
    secrets: [jwt_secret]
    init: true                                 # tini as PID 1: forwards signals, reaps zombie processes
    stop_grace_period: 30s                     # must be longer than SHUTDOWN_TIMEOUT_MS (25 s)
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ['no-new-privileges:true']
    mem_limit: 512m                            # V8 sizes its heap from this (section 12.10)
    cpus: 1.0
    logging:
      driver: json-file
      options: { max-size: 10m, max-file: '5' } # without this, the log file grows until the disk is full
secrets:
  jwt_secret:
    file: ./secrets/jwt_secret                 # on a real host: created by your provisioning, mode 0400, never committed
```

```text
health:  healthy
version: {"version":"1.4.0","gitSha":"abc1234"}
PID 1:   /sbin/docker-init -- docker-entrypoint.sh node src/server.js
secret found in 'docker inspect': 0 times
startup log: "jwtSecret":"[redacted]"
stopped in 6 s: shutdown: started shutdown: complete
```

The container is healthy in production mode, so the secret was read from the file; it appears nowhere in `docker inspect`, and the
startup log shows it redacted. (The 5 to 6 seconds to stop are the readiness delay, [section 12.9](#129-graceful-shutdown-on-real-platforms).)

### Checklist

```text
┌──────────────┬─────────────────────────────────────────────────────┐
│ Layer        │ Do                                                  │
╞══════════════╪═════════════════════════════════════════════════════╡
│ Image        │ Slim or distroless base, pinned; production         │
│              │ dependencies only; rebuild weekly for OS patches;   │
│              │ scan it (Trivy, Grype, Docker Scout)                │
├──────────────┼─────────────────────────────────────────────────────┤
│ Container    │ Non-root user; read-only root filesystem; cap_drop  │
│              │ ALL; no-new-privileges; memory and CPU limits       │
├──────────────┼─────────────────────────────────────────────────────┤
│ Secrets      │ From a secret manager, as files; never in images,   │
│              │ build args, git, logs or URLs; rotate them          │
├──────────────┼─────────────────────────────────────────────────────┤
│ Network      │ TLS at the load balancer or ingress; app port not   │
│              │ public; set trust proxy to the real number of       │
│              │ proxies                                             │
├──────────────┼─────────────────────────────────────────────────────┤
│ Node         │ A supported LTS line; apply security releases       │
│              │ within days (nodejs.org/en/blog/vulnerability)      │
├──────────────┼─────────────────────────────────────────────────────┤
│ Dependencies │ npm ci from a lock file; npm audit in CI; review    │
│              │ new dependencies; install scripts off (npm 12       │
│              │ default)                                            │
├──────────────┼─────────────────────────────────────────────────────┤
│ Pipeline     │ Least-privilege tokens; actions pinned; protected   │
│              │ branches; required reviews for production           │
├──────────────┼─────────────────────────────────────────────────────┤
│ Runtime      │ No debug endpoints or --inspect in production;      │
│              │ diagnostic reports treated as secrets               │
└──────────────┴─────────────────────────────────────────────────────┘
```

**`trust proxy`** deserves a note. Express reads the client IP from `X-Forwarded-For` only if you tell it how many proxies to trust.
Trust too many (or `true`) and any client can **fake its IP** by sending the header, defeating per-IP rate limits (chapter 6).
Trust too few and every request appears to come from the load balancer. The config defaults to `0` and a test now checks that default:
mutation testing showed nothing caught a change to it.

---

## 12.9 Graceful shutdown on real platforms

### Introduction

[Section 9.10](09-Performance-and-Scalability.md#910-graceful-shutdown) builds the shutdown sequence and tests it: readiness off, delay,
`server.close()`, `Connection: close`, close resources, exit, with a deadline. [src/server.js](examples/12-production/src/server.js)
uses a compact version of it:

```js
// file: src/server.js
// Process entry point: configuration, logging, HTTP server, signals. Chapter 9.10 explains the shutdown sequence in detail.
import http from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { ConfigError, describeConfig, loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { createApp } from './app.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  if (!(err instanceof ConfigError)) throw err;
  console.error(err.message);       // no logger yet: the log level itself is configuration
  process.exit(78);                 // EX_CONFIG: a distinct code makes "bad config" easy to spot in restart loops
}

const logger = createLogger(config);
const health = { ready: false };
const server = http.createServer(createApp({ config, logger, health }));
server.keepAliveTimeout = 65_000;   // longer than the load balancer's idle timeout (chapter 9.6)

// Once closing, every response tells the client not to reuse its connection, so server.close() can finish (chapter 9.10).
let closing = false;
server.prependListener('request', (req, res) => {
  const writeHead = res.writeHead;
  res.writeHead = function (...args) {
    if (closing && !res.headersSent) res.setHeader('connection', 'close');
    return writeHead.apply(this, args);
  };
});

server.listen(config.port, () => {
  health.ready = true;
  logger.info({ config: describeConfig(config), node: process.version, pid: process.pid }, 'listening');
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutdown: started');
  setTimeout(() => { logger.error('shutdown: timed out'); process.exit(1); }, config.shutdownTimeoutMs).unref();
  health.ready = false;                       // the load balancer stops sending new requests...
  await sleep(config.readinessDelayMs);       // ...after its next health check
  closing = true;
  server.close(() => {                        // resolves when in-flight requests have finished
    logger.info('shutdown: complete');
    process.exit(0);
  });
  server.closeIdleConnections();
}

process.once('SIGTERM', () => shutdown('SIGTERM'));   // docker stop, Kubernetes, systemd
process.once('SIGINT', () => shutdown('SIGINT'));     // Ctrl+C
process.on('unhandledRejection', (err) => { logger.fatal({ err }, 'unhandled rejection'); process.exit(1); });
process.on('uncaughtException', (err) => { logger.fatal({ err }, 'uncaught exception'); process.exit(1); });
```

This section is about making the platform and the app agree.

### Why it matters

The sequence only works if the signal reaches Node ([section 12.5](#125-process-management)) and the platform waits long enough. The
deploy demo's zero failures depend on both.

### Settings that must agree

```text
┌─────────────────────┬──────────────────────────────────────────────┐
│ Setting             │ Where, and the rule                          │
╞═════════════════════╪══════════════════════════════════════════════╡
│ Grace period        │ Docker stop_grace_period (default 10 s),     │
│                     │ Kubernetes terminationGracePeriodSeconds     │
│                     │ (default 30 s), systemd TimeoutStopSec.      │
│                     │ Longer than SHUTDOWN_TIMEOUT_MS              │
├─────────────────────┼──────────────────────────────────────────────┤
│ SHUTDOWN_TIMEOUT_MS │ App (25 s here). Longer than the slowest     │
│                     │ request plus the readiness delay             │
├─────────────────────┼──────────────────────────────────────────────┤
│ READINESS_DELAY_MS  │ App (5 s here). At least one health-check    │
│                     │ interval of the load balancer                │
├─────────────────────┼──────────────────────────────────────────────┤
│ keepAliveTimeout    │ App (65 s here). Longer than the load        │
│                     │ balancer's idle timeout (section 9.6)        │
├─────────────────────┼──────────────────────────────────────────────┤
│ preStop hook        │ Kubernetes, optional. A short sleep, giving  │
│                     │ endpoint removal time to reach every node    │
└─────────────────────┴──────────────────────────────────────────────┘
```

The Compose file's `stop_grace_period: 30s` against the app's 25 s deadline is the pattern: the app always finishes, or gives up and
logs it, before the platform kills it. If the grace period is shorter, SIGKILL arrives mid-shutdown, with no log to say so.

**Kubernetes order of events.** On pod deletion, Kubernetes sends SIGTERM and removes the pod from Service endpoints **at the same
time**. Load balancers and kube-proxy on other nodes learn about it a little later, so requests can still arrive after SIGTERM. That is
what the readiness delay covers: keep serving for a few seconds before closing.

---

## 12.10 Production troubleshooting

### Introduction

In production you cannot add `console.log` and rerun. You work from what the process left behind (exit code, logs, metrics) and from
what you can ask a **running** process without restarting it.

### Why it matters

A restart destroys the evidence: the leaked heap, the stuck request, the blocked loop. Knowing what to collect first shortens incidents.

### How did it die? Exit codes

[demos/troubleshoot.sh](examples/12-production/demos/troubleshoot.sh) ends four containers in four different ways:

```text
unhandled promise rejection              exit=1    OOMKilled=false Error: db down
invalid configuration (our code 78)      exit=78   OOMKilled=false
JS heap leak, -m 256m                    exit=139  OOMKilled=false FATAL ERROR: Ineffective mark
Buffer leak (outside the heap), -m 256m  exit=137  OOMKilled=true
```

```text
┌────────────────┬─────────────┬─────────────────────────────────────┐
│ Exit           │ Look at     │ Likely cause                        │
╞════════════════╪═════════════╪═════════════════════════════════════╡
│ 1              │ The last    │ Uncaught exception or unhandled     │
│                │ error in    │ rejection                           │
│                │ the logs    │                                     │
├────────────────┼─────────────┼─────────────────────────────────────┤
│ 78             │ Startup     │ Invalid configuration (this app's   │
│                │ output      │ convention)                         │
├────────────────┼─────────────┼─────────────────────────────────────┤
│ 134 or 139     │ FATAL       │ V8 heap exhausted: a leak, or a     │
│                │ ERROR: ...  │ heap limit too small. Exit 139 on   │
│                │ heap limit  │ both Node 24 and 26 here, though    │
│                │ in stderr   │ 134 (abort) is often quoted         │
├────────────────┼─────────────┼─────────────────────────────────────┤
│ 137 with       │ docker      │ The container's memory limit was    │
│ OOMKilled=true │ inspect,    │ hit, usually by memory outside the  │
│                │ kubectl     │ JS heap: Buffers, native modules,   │
│                │ describe    │ many threads                        │
│                │ pod         │                                     │
├────────────────┼─────────────┼─────────────────────────────────────┤
│ 137 without    │ Platform    │ SIGKILL after the grace period: the │
│ OOMKilled      │ events      │ process ignored SIGTERM or shut     │
│                │             │ down too slowly                     │
├────────────────┼─────────────┼─────────────────────────────────────┤
│ 143            │ Platform    │ SIGTERM with no handler: stopped,   │
│                │ events      │ not graceful                        │
└────────────────┴─────────────┴─────────────────────────────────────┘
```

[Section 1.6](01-NodeJS-Fundamentals.md#exit-codes-and-fatal-errors) lists the general exit codes.

### Heap limits in containers

```text
node:24-bookworm-slim  -m 256m  heap limit 259 MB
node:24-bookworm-slim  -m 1g    heap limit 560 MB
node:24-bookworm-slim  -m 4g    heap limit 2240 MB
node:26-bookworm-slim  -m 256m  heap limit 262 MB
node:26-bookworm-slim  -m 1g    heap limit 536 MB
node:26-bookworm-slim  -m 4g    heap limit 2144 MB
```

Node sizes the V8 heap from the **container's** memory limit (about half of it at 1 GB and above). At 256 MB the heap limit is
**larger than the container**, so the kernel's OOM killer can strike before V8 reports anything. For small containers, set the heap
explicitly below the limit, leaving room for Buffers and native memory: `NODE_OPTIONS=--max-old-space-size=192` in a 256 MB container.

### Asking a running process

```text
== 4. Diagnostic report on demand (SIGUSR2), no restart needed
   sections: header, javascriptStack, javascriptHeap, nativeStack, resourceUsage, uvthreadResourceUsage, libuv, workers, environmentVariables, userLimits, sharedObjects
   node v26.14.0 | CPU used 343 ms | heap used 17 MB | rss 85 MB
   libuv handles: async=3 timer=2 check=2 idle=1 prepare=1 signal=3 pipe=2 tcp=1 loop=1
   JS stack at signal: (none: the loop was idle)
   environmentVariables includes JWT_SECRET: true <- treat reports as secrets
== 5. Attach a debugger to the running process (SIGUSR1)
Debugger listening on ws://127.0.0.1:9229/<id>
```

```text
┌────────────┬──────────────────────────────────┬────────────────────┐
│ Tool       │ How to trigger                   │ Shows, and cost    │
╞════════════╪══════════════════════════════════╪════════════════════╡
│ Diagnostic │ Start with --report-on-signal,   │ Stacks, heap       │
│ report     │ then kill -USR2. Also            │ summary, open      │
│            │ --report-on-fatalerror and       │ handles, resource  │
│            │ --report-uncaught-exception      │ usage,             │
│            │                                  │ environment.       │
│            │                                  │ Milliseconds; safe │
├────────────┼──────────────────────────────────┼────────────────────┤
│ Heap       │ --heapsnapshot-signal=SIGUSR2,   │ Every object on    │
│ snapshot   │ or                               │ the heap (section  │
│            │ --heapsnapshot-near-heap-limit=2 │ 9.4). Pauses the   │
│            │                                  │ process; needs     │
│            │                                  │ memory about the   │
│            │                                  │ size of the heap   │
├────────────┼──────────────────────────────────┼────────────────────┤
│ CPU        │ --cpu-prof, or the inspector     │ Where CPU time     │
│ profile    │                                  │ goes (section      │
│            │                                  │ 9.3). Small while  │
│            │                                  │ recording          │
├────────────┼──────────────────────────────────┼────────────────────┤
│ Inspector  │ kill -USR1 <pid>                 │ A full debugger on │
│            │                                  │ 127.0.0.1:9229. A  │
│            │                                  │ breakpoint stops   │
│            │                                  │ every request:     │
│            │                                  │ never pause a live │
│            │                                  │ instance           │
└────────────┴──────────────────────────────────┴────────────────────┘
```

- **The report includes every environment variable**, including `JWT_SECRET` here. Store and share reports like secrets.
- **The inspector listens on 127.0.0.1 inside the container**: reach it with `kubectl port-forward` or an SSH tunnel, never by
  publishing port 9229.
- **Take an instance out of the load balancer first** (or use a copy of the traffic) before profiling or snapshotting.

### A troubleshooting order

```text
┌──────┬───────────────┬─────────────────────────────────────────────┐
│ Step │ Question      │ Where                                       │
╞══════╪═══════════════╪═════════════════════════════════════════════╡
│ 1    │ What changed? │ Deploys, config changes, traffic,           │
│      │               │ dependencies (the version field and deploy  │
│      │               │ markers)                                    │
├──────┼───────────────┼─────────────────────────────────────────────┤
│ 2    │ Is it all     │ Metrics by instance; one bad instance       │
│      │ instances or  │ suggests state, a leak or a bad node        │
│      │ one?          │                                             │
├──────┼───────────────┼─────────────────────────────────────────────┤
│ 3    │ How did it    │ Exit codes, OOMKilled, restart counts, the  │
│      │ fail?         │ last log lines before the restart           │
├──────┼───────────────┼─────────────────────────────────────────────┤
│ 4    │ Is it the app │ Latency by route and by downstream call;    │
│      │ or a          │ database and queue metrics                  │
│      │ dependency?   │                                             │
├──────┼───────────────┼─────────────────────────────────────────────┤
│ 5    │ Mitigate      │ Roll back, scale out, turn a flag off;      │
│      │ first         │ investigate after users are safe            │
├──────┼───────────────┼─────────────────────────────────────────────┤
│ 6    │ Collect       │ A report, a heap snapshot or a CPU profile  │
│      │ before        │ from an affected instance                   │
│      │ restarting    │                                             │
├──────┼───────────────┼─────────────────────────────────────────────┤
│ 7    │ Fix, then     │ A test, an alert, a limit; write the        │
│      │ prevent       │ incident down without blame                 │
└──────┴───────────────┴─────────────────────────────────────────────┘
```

---

## Best practices

1. **Validate all configuration at startup** and exit with a distinct code; production requires every value explicitly.
2. **Deliver secrets as files** from a secret manager; never in images, build args, logs or `docker inspect`.
3. **Set `NODE_ENV=production` in the image**, and do not let library behaviour depend on it silently: test your error responses.
4. **Multi-stage, slim, pinned images**: `npm ci --omit=dev`, `.dockerignore`, non-root user, root-owned code.
5. **Exec-form `CMD ["node", …]`**, never `npm start` or the shell form, and handle SIGTERM.
6. **One process per container**; let the orchestrator restart and scale.
7. **Build the image once per commit**, tag it with the commit, and promote the same image through environments.
8. **Zero-downtime strategies** (rolling, blue-green, canary) with readiness checks and backward-compatible changes.
9. **Grace period > shutdown deadline > slowest request + readiness delay.**
10. **Logs to stdout with the version on every line**; rotation and shipping belong to the platform.
11. **Harden at run time**: read-only filesystem, no capabilities, memory limits, heap limit below the container limit.
12. **Know how to ask a live process** (reports, snapshots, the inspector) and treat what it returns as sensitive.

---

## Common mistakes

```text
┌────────────────┬────────────────────────┬──────────────────────────┐
│ Mistake        │ Result                 │ Fix                      │
╞════════════════╪════════════════════════╪══════════════════════════╡
│ CMD npm start  │ SIGTERM never reaches  │ CMD ["node",             │
│                │ the app; shutdown      │ "src/server.js"]         │
│                │ skipped; npm logs an   │                          │
│                │ error                  │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ Shell-form CMD │ 10 s stop, then        │ Exec form                │
│                │ SIGKILL (exit 137)     │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ NODE_ENV unset │ Express sends stacks   │ ENV NODE_ENV=production; │
│ in production  │ and internal addresses │ own error handler        │
│                │ to clients             │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ Secret as -e   │ Visible in docker      │ Secret files, read via   │
│ or build arg   │ inspect or docker      │ KEY_FILE                 │
│                │ history                │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ FROM           │ Different builds from  │ Pinned version, npm ci   │
│ node:latest,   │ the same commit        │                          │
│ npm install    │                        │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ COPY . .       │ Host node_modules and  │ .dockerignore            │
│ without        │ .env in the image      │                          │
│ .dockerignore  │                        │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ Running as     │ An RCE can rewrite the │ USER node                │
│ root           │ app and the container  │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ Recreate       │ Errors for every       │ Rolling or blue-green    │
│ deploys        │ request in the gap     │ with readiness           │
├────────────────┼────────────────────────┼──────────────────────────┤
│ Grace period   │ SIGKILL mid-shutdown,  │ stop_grace_period >      │
│ shorter than   │ no log                 │ deadline                 │
│ shutdown       │                        │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ No log         │ Disk fills, host fails │ json-file max-size, or a │
│ rotation       │                        │ log agent                │
├────────────────┼────────────────────────┼──────────────────────────┤
│ Heap limit     │ Kernel OOM kill (137)  │ --max-old-space-size     │
│ above          │ without a V8 message   │ below the limit          │
│ container      │                        │                          │
│ limit          │                        │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ Restarting to  │ Endless crash loop     │ Distinct exit code;      │
│ fix a config   │                        │ RestartPreventExitStatus │
│ error          │                        │                          │
├────────────────┼────────────────────────┼──────────────────────────┤
│ Restarting     │ The leak or hang is    │ Report or snapshot first │
│ before         │ gone, cause unknown    │                          │
│ collecting     │                        │                          │
│ evidence       │                        │                          │
└────────────────┴────────────────────────┴──────────────────────────┘
```

---

## Key takeaways

- **Configuration is validated once, at startup**, and a bad deploy never becomes healthy. Zod reports type problems first and
  environment rules only once types pass.
- **The image is the release**: 258 MB instead of 1.28 GB, 81 packages instead of 190, uid 1000 instead of root, built once per commit.
- **How the container starts decides whether shutdown works**: only exec form ran the app's shutdown; `npm start` silently skipped it.
- **Blue-green deployed under load with 0 failures**; recreate failed 1,404 requests in the same test.
- **Secrets leak through side doors**: `docker inspect` for variables, `docker history` for build args, diagnostic reports for both.
- **Exit codes tell the story**: 1 crash, 78 configuration, 137 with OOMKilled for container memory, 139 here for V8 heap exhaustion.
- **V8 sizes its heap from the container limit**, and in small containers that heap limit exceeds the container itself.

---

## Practical exercises

**1. Break the config, then fix it in order.** Start `src/server.js` with `NODE_ENV=production PORT=0 CORS_ORIGINS=shop.example`. Predict
the output before running it. Then fix each problem in turn and note when the "required in production" messages appear, and why.

**2. A secret you forgot.** Add a required `STRIPE_API_KEY` (starting with `sk_`) in production only, readable through
`STRIPE_API_KEY_FILE`. Write the tests first: missing, wrong prefix, from a file, redacted by `describeConfig`.

**3. Signals, your way.** Add a row to `demos/docker-signals.sh` for `CMD ["sh", "-c", "exec node src/server.js"]`. Predict the result,
run it, and explain the difference from the shell-form row.

**4. A rolling deploy.** Extend `demos/deploy.sh` with a third strategy: two instances (`blue1`, `blue2`) behind nginx, replaced one at
a time, each new one ready before the next old one stops. Use an nginx `upstream` with both names. Count failures and compare with the
two measured strategies.

**5. Make the heap fit.** Run the JS-heap-leak container with `-m 256m` and `NODE_OPTIONS=--max-old-space-size=160`. Which exit code
and message do you get now, and why is that better than an OOM kill?

**6. A canary in the pipeline.** Sketch (in YAML or pseudocode) a `deploy-production` job that sends 10% of traffic to the new image,
waits ten minutes, compares the 5xx rate by `version` with the old release, and either continues or rolls back. Which metric query
would you use, and what threshold?

---

## Related files

- Previous: [11-TypeScript-with-NodeJS.md](11-TypeScript-with-NodeJS.md)
- [00-README.md](00-README.md): roadmap
- [examples/12-production/](examples/12-production/): all code; `sh run-all.sh`, then `sh demos/docker-all.sh` on a Docker host
- Next: [13-Backend-Architecture-and-Design-Patterns.md](13-Backend-Architecture-and-Design-Patterns.md): layers, repository, services, dependency injection,
  patterns, monolith vs microservices

## Sources

- [The Twelve-Factor App](https://12factor.net/) (config, dev/prod parity, logs, disposability)
- [Docker: Dockerfile reference](https://docs.docker.com/reference/dockerfile/) and
  [building best practices](https://docs.docker.com/build/building/best-practices/)
- [Docker official image for Node.js: best practices](https://github.com/nodejs/docker-node/blob/main/docs/BestPractices.md)
- [Node.js 26: Diagnostic report](https://nodejs.org/docs/latest-v26.x/api/report.html) and
  [command-line options](https://nodejs.org/docs/latest-v26.x/api/cli.html)
- [Express: production best practices](https://expressjs.com/en/advanced/best-practice-performance.html)
- [GitHub Actions: workflow syntax](https://docs.github.com/actions/reference/workflow-syntax-for-github-actions) and
  [security hardening](https://docs.github.com/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions)
- [Kubernetes: pod termination](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/#pod-termination) and
  [rolling updates](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-update-deployment)
- [systemd.exec: credentials](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html#Credentials)
