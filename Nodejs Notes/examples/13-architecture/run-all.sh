#!/bin/sh
# Runs the tests, the architecture check, the demos and the CLI. Needs Node 24+; no database server needed (node:sqlite).
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
r npm test
r node scripts/check-architecture.js
r node scripts/check-architecture.js bad
for d in pipeline singleton shared-connection events-in-transaction boundary-cost; do r node demos/$d.mjs; done
r node scripts/place-order.js alice kb-1:1 cable-1:2 --shipping express
r node scripts/place-order.js bob dock-1:1 --token tok_declined
