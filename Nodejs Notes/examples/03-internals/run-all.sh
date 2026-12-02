#!/bin/sh
# Runs every chapter 03 example. Usage: sh run-all.sh   (needs Node 24 or 26; pool/ examples need Linux)
cd "$(dirname "$0")" || exit 1
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
for f in requests/lifecycle requests/keepalive requests/disconnect; do r node $f.mjs; done
r node loop/phases.cjs
for f in loop/delay pool/who-runs pool/sockets nonblocking/readiness bound/classify bound/regex child/exec-file \
  child/injection child/spawn-stream child/fork-parent child/signals child/memory workers/basic \
  workers/copy-transfer-share workers/race workers/use-pool; do r node $f.mjs; done
for n in 1 2 4 8; do r node cluster/server.mjs $n; done
r node cluster/server.mjs 2 crash
for f in cluster/state buffers/basics; do r node $f.mjs; done
r node --expose-gc buffers/unsafe.mjs
r node streams/memory.mjs readFile; r node streams/memory.mjs stream
for f in csv-import pipe-vs-pipeline download web; do r node streams/$f.mjs; done
r node backpressure/ignore.mjs ignore; r node backpressure/ignore.mjs respect
r node backpressure/defaults.mjs; r node concurrency/layers.mjs
r node --test workers/pool.test.mjs streams/csv-import.test.mjs
