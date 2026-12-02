#!/bin/sh
# Run as a normal user: some examples show permission errors.
# Runs every chapter 04 example. Usage: sh run-all.sh   (needs Node 24 or 26; the HTTPS example also needs openssl)
cd "$(dirname "$0")" || exit 1
r() { echo "\$ $*"; "$@" 2>&1; echo "[exit $?]"; echo; }
for f in fs/apis fs/errors fs/exists fs/atomic-demo fs/dirs fs/filehandle path/basics http/fetch-client http/client-demo \
  http/headers events/basics events/throwing events/leak-warning events/promises events/event-target \
  stream/paginated-readable stream/compose-demo buffer/file-type buffer/binary crypto/random crypto/hash-hmac \
  crypto/passwords crypto/encrypt crypto/sign crypto/webcrypto os/info util/tools timers/promises timers/handles \
  timers/interval-overlap zlib/compare zlib/bomb zlib/http-compress als/request-context; do r node $f.mjs; done
r sh -c 'ulimit -n 1024; node fs/leak.mjs'
r sh -c 'node process/cli.mjs report --month 2026-11 < process/orders.txt'
r sh -c 'node process/cli.mjs report -m 2026-11 --format csv -v < process/orders.txt'
r node process/cli.mjs report --month nov
r node process/cli.mjs report --mnth 2026-11
r node util/debuglog.mjs
r env NODE_DEBUG=shop node util/debuglog.mjs
if [ -f "${CERT_DIR:-/tmp/dev-cert}/cert.pem" ] || sh http/make-dev-cert.sh; then r node http/https-server.mjs; fi
r node --test core.test.mjs path/*.test.mjs events/*.test.mjs
