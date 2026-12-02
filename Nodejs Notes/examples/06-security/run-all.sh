#!/bin/sh
# Installs dependencies if needed, runs the demos and the tests. Needs Node 24.7+ (crypto.argon2).
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
for d in sessions bcrypt-72 timing jwt-pitfalls oidc sql-injection nosql-injection xss headers secrets cors; do r node demos/$d.mjs; done
r npm test
