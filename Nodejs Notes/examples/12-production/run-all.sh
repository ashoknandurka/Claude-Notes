#!/bin/sh
# Tests, lint and the configuration demos. Needs Node 24+.
# The Docker demos run on the host (they start containers): sh demos/docker-all.sh
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm ci --no-audit --no-fund
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
r npm test
r npm run lint
echo '$ node demos/express-default-errors.mjs   (NODE_ENV unset, production, Production)'
node demos/express-default-errors.mjs 2>/dev/null
NODE_ENV=production node demos/express-default-errors.mjs 2>/dev/null
NODE_ENV=Production node demos/express-default-errors.mjs 2>/dev/null
echo
echo '$ NODE_ENV=production PORT=eighty LOG_LEVEL=loud node src/server.js'
NODE_ENV=production PORT=eighty LOG_LEVEL=loud node src/server.js; echo "[exit $?]"; echo
echo '$ NODE_ENV=production node src/server.js'
NODE_ENV=production node src/server.js; echo "[exit $?]"
