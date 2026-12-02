#!/bin/sh
# Runs every test suite and quality check of chapter 10. Needs Node 24+; the integration tests need DATABASE_URL;
# Stryker needs the ps command (procps).
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
r npm test
r npm run test:vitest
r npm run test:jest
r npm run test:integration
r npm run coverage
r npx vitest run --config vitest.weak.config.js --coverage
r node --test --test-randomize --test-random-seed=1 test/flaky/cart-session.test.js
r node --test --test-randomize --test-random-seed=1 test/flaky/cart-session-fixed.test.js
r npx eslint src test
r npx eslint bad/lint-me.js
r npx prettier --check .
r npx knip
r npx stryker run
r npx stryker run stryker.weak.config.json
