#!/bin/sh
# file: demos/docker-image.sh    Builds the naive and the production image and compares them. Run from 12-production/.
set -e
export DOCKER_BUILDKIT=0          # the legacy builder: works on any Docker; BuildKit gives the same result here
docker build -q -t shop-api:naive -f Dockerfile.naive . >/dev/null 2>&1
docker build -q -t shop-api:1.4.0 --build-arg APP_VERSION=1.4.0 --build-arg GIT_SHA=abc1234 . >/dev/null 2>&1

echo "== image sizes"
docker image ls --format '{{.Repository}}:{{.Tag}}  {{.Size}}' | grep -E '^shop-api:(naive|1\.4\.0) '

echo "== what is inside /app"
for t in naive 1.4.0; do
  printf '%-6s ' "$t:"; docker run --rm --entrypoint sh "shop-api:$t" -c 'ls -A /app | tr "\n" " "; echo; printf "       node_modules packages: "; ls /app/node_modules | wc -l'
done

echo "== who runs the process"
for t in naive 1.4.0; do printf '%-6s ' "$t:"; docker run --rm --entrypoint id "shop-api:$t"; done

echo "== can the process change its own code?"
for t in naive 1.4.0; do
  printf '%-6s ' "$t:"; docker run --rm --entrypoint sh "shop-api:$t" -c 'echo hacked >> /app/src/app.js && echo "yes, wrote to src/app.js" || true' 2>&1 | tail -1
done

echo "== hardened run: read-only filesystem, no capabilities, no privilege escalation"
docker run -d --name hardened --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  -e DATABASE_URL=postgres://u:p@db/shop -e JWT_SECRET=0123456789abcdef0123456789abcdef shop-api:1.4.0 >/dev/null 2>&1
sleep 2
docker exec hardened node -e "fetch('http://127.0.0.1:3000/version').then(r => r.text()).then(console.log)"
docker exec hardened sh -c 'touch /app/x 2>&1; touch /tmp/ok && echo "/tmp is writable (tmpfs)"'
docker rm -f hardened >/dev/null 2>&1
