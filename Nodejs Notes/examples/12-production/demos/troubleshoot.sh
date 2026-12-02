#!/bin/sh
# file: demos/troubleshoot.sh    Production diagnostics on a running container. Needs shop-api:1.4.0.
env='-e DATABASE_URL=postgres://u:p@db/shop -e JWT_SECRET=0123456789abcdef0123456789abcdef -e LOG_LEVEL=warn'
heap='Math.round(v8.getHeapStatistics().heap_size_limit / 2 ** 20) + " MB"'

echo "== 1. V8 heap limit follows the container memory limit"
for img in node:24-bookworm-slim node:26-bookworm-slim; do
  for m in 256m 1g 4g; do printf '%s  -m %-5s heap limit %s\n' "$img" "$m" "$(docker run --rm -m "$m" "$img" node -p "$heap")"; done
done

echo "== 2. How it died: exit codes"
die() {  # die <label> <docker run args...>
  label=$1; shift
  docker run --name dead "$@" >/dev/null 2>dead.log
  printf '%-40s exit=%-4s OOMKilled=%-5s %s\n' "$label" "$(docker inspect -f '{{.State.ExitCode}}' dead)" \
    "$(docker inspect -f '{{.State.OOMKilled}}' dead)" "$(grep -m1 -oE 'FATAL ERROR: [^-]*|Error: [a-z ]+' dead.log)"
  docker rm dead >/dev/null; rm -f dead.log
}
die 'unhandled promise rejection'          node:26-bookworm-slim node -e "Promise.reject(new Error('db down'))"
die 'invalid configuration (our code 78)'  -e NODE_ENV=production shop-api:1.4.0
die 'JS heap leak, -m 256m'                -m 256m node:26-bookworm-slim node -e "const a = []; for (;;) a.push({ n: a.length, s: 'x' + a.length })"
die 'Buffer leak (outside the heap), -m 256m' -m 256m --memory-swap 256m node:26-bookworm-slim node -e "const a = []; for (;;) a.push(Buffer.alloc(1e6, 1))"

echo "== 3. Restart policy: a crash loop is visible in RestartCount"
docker run -d --name loop --restart on-failure:3 -e NODE_ENV=production shop-api:1.4.0 >/dev/null
sleep 8
docker inspect -f 'status={{.State.Status}} restarts={{.RestartCount}} exit={{.State.ExitCode}}' loop
docker logs loop 2>&1 | sort | uniq -c
docker rm -f loop >/dev/null

echo "== 4. Diagnostic report on demand (SIGUSR2), no restart needed"
docker run -d --name app $env -e NODE_OPTIONS='--report-on-signal --report-directory=/tmp' shop-api:1.4.0 >/dev/null
sleep 2
docker kill -s SIGUSR2 app >/dev/null; sleep 1
docker exec app sh -c 'cat /tmp/report.*.json' | node -e "
let s = ''; process.stdin.on('data', (d) => s += d).on('end', () => {
  const r = JSON.parse(s);
  console.log('   sections:', Object.keys(r).join(', '));
  console.log('   node', r.header.nodejsVersion, '| CPU used', Math.round(r.resourceUsage.userCpuSeconds * 1000) + ' ms',
    '| heap used', Math.round(r.javascriptHeap.usedMemory / 2 ** 20) + ' MB', '| rss', Math.round(r.resourceUsage.rss / 2 ** 20) + ' MB');
  console.log('   libuv handles:', Object.entries(r.libuv.reduce((m, h) => (m[h.type] = (m[h.type] ?? 0) + 1, m), {})).map(([k, v]) => k + '=' + v).join(' '));
  console.log('   JS stack at signal:', r.javascriptStack.message || '(none: the loop was idle)');
  console.log('   environmentVariables includes JWT_SECRET:', 'JWT_SECRET' in r.environmentVariables, '<- treat reports as secrets');
});"

echo "== 5. Attach a debugger to the running process (SIGUSR1)"
docker kill -s SIGUSR1 app >/dev/null; sleep 1
docker logs app 2>&1 | grep -E 'Debugger listening' | sed -E 's#[0-9a-f-]{36}#<id>#'
docker rm -f app >/dev/null
