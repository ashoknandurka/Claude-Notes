#!/bin/sh
# Type-checks with TypeScript 7 and 6, builds, lints, tests, and shows what the compiler catches in bad/. Needs Node 24+.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
r npx tsc -v
r npm run typecheck
r npm run typecheck:ts6
r npm run build
r npm test
r npx eslint src test
r npx tsc --noEmit -p tsconfig.bad.json
r npx eslint bad/floating.ts
r node bad/not-erasable.ts
