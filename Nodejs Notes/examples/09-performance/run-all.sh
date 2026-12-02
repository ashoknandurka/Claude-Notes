#!/bin/sh
# Runs the demos and the tests. Needs Node 24+. The load-balancing demo needs Docker: see lb/compose.yaml.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
for d in blocking profile-search find-leak load-shedding logging-cost graceful-shutdown; do r node demos/$d.mjs; done
r npm test
