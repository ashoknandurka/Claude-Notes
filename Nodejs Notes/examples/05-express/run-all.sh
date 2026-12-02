#!/bin/sh
# Installs dependencies if needed, runs the demos and the tests. Needs Node 24 or 26.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
r node demos/middleware-order.mjs
r node demos/offset-vs-cursor.mjs
r npm test
