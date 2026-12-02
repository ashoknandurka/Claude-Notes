#!/bin/sh
# Needs MONGO_URL (a replica set) and DATABASE_URL; see compose.yaml. Needs Node 24+.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
[ -d src/generated ] || npx prisma generate >/dev/null
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
r node src/pg/migrate.js
r node demos/mongo-indexes.mjs
r node demos/mongo-aggregation.mjs
r node --expose-gc demos/mongo-lean.mjs
r node demos/pg-n-plus-one.mjs
r node demos/pg-pool.mjs
r node demos/prisma-demo.ts
r npm test
