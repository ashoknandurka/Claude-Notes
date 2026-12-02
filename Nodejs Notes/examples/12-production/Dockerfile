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
