#!/bin/sh
# Runs every chapter 01 example. Usage: sh run-all.sh   (needs Node 24 or 26)
cd "$(dirname "$0")" || exit 1
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
r node layers.mjs
r node many-waits.mjs
r node blocking.mjs
r node compare-globals.mjs
r node --allow-natives-syntax hidden-classes.cjs
r node shapes-bench.mjs
r node heap.mjs
for n in 1 4 8; do r env UV_THREADPOOL_SIZE=$n node thread-pool.mjs; done
r node pool-starvation.mjs 0
r node pool-starvation.mjs 4
for f in lifecycle unref unhandled never-settles; do r node runtime/$f.mjs; done
for f in order enum not-checked; do r node runtime/$f.ts; done
r node --env-file=runtime/demo.env runtime/env.mjs
r env PORT=9999 node --env-file=runtime/demo.env runtime/env.mjs
r node --permission runtime/read-secret.mjs
for f in wrapper use-counter exports-trap cycle-cjs/orders interop; do r node modules/$f.cjs; done
for f in use-live hoisted missing-export esm-meta interop no-ext pkg/app; do r node modules/$f.mjs; done
(cd shop-api && r npm test)
