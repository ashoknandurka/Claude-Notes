#!/bin/sh
# Runs every cheat-sheet snippet and the test. Needs Node 24+.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
r sh check-flags.sh
r node snippets/event-loop.cjs
r node snippets/async.mjs
r node snippets/core.mjs
r node snippets/modules.cjs
r node snippets/defaults.cjs
r npm test
