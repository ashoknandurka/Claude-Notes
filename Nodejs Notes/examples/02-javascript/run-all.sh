#!/bin/sh
# Runs every chapter 02 example (some fail on purpose). Usage: sh run-all.sh   (needs Node 24 or 26)
cd "$(dirname "$0")" || exit 1
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
for f in sync/three-ways sync/server-block stack/trace stack/overflow stack/hoisting stack/this stack/async-gap \
  loop/order loop/between loop/nexttick-esm loop/nexttick-tla; do r node $f.mjs; done
r node loop/nexttick-cjs.cjs
r node loop/starve.mjs micro; r node loop/starve.mjs macro
for f in loop/chunked callbacks/zalgo callbacks/trycatch callbacks/promisify promises/executor promises/chain \
  promises/combinators promises/all-keeps-running promises/limit promises/with-resolvers \
  await/steps await/sequential await/late-await await/foreach await/return-await await/race-condition await/cancel \
  await/race-timeout await/stream-loop closures/counter closures/loop closures/stale; do r node $f.mjs; done
for f in closures/retain closures/shared-context memory/weakmap; do r node --expose-gc $f.mjs; done
for f in errors/cause errors/finally errors/using errors/emitter errors/fatal memory/values memory/gc-events; do r node $f.mjs; done
r node --max-old-space-size=64 memory/oom.mjs
r node --test promises/*.test.mjs memory/*.test.mjs
