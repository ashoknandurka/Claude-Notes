#!/bin/sh
# Needs REDIS_URL and DATABASE_URL (see compose.yaml). Needs Node 24+.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
for d in scheduled-jobs queue-api cache-latency retry-storm breaker sse-raw; do r node demos/$d.mjs; done
r npm test
