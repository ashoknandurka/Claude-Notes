#!/bin/sh
# file: demos/compose.sh    Starts deploy/compose.yaml, checks it, stops it. Needs shop-api:1.4.0.
set -e
f=deploy/compose.yaml
mkdir -p deploy/secrets && head -c 32 /dev/urandom | base64 | tr -d '\n=' > deploy/secrets/jwt_secret
docker compose -f $f up -d --wait 2>/dev/null       # --wait: returns when the health check passes
c=$(docker compose -f $f ps -q api)
echo "health:  $(docker inspect -f '{{.State.Health.Status}}' "$c")"
echo "version: $(docker exec "$c" node -e "fetch('http://127.0.0.1:3000/version').then(r => r.text()).then(console.log)")"
echo "PID 1:   $(docker exec "$c" sh -c 'tr "\0" " " < /proc/1/cmdline')"
echo "secret found in 'docker inspect': $(docker inspect "$c" | grep -c "$(cat deploy/secrets/jwt_secret)" || true) times"
echo "startup log: $(docker logs "$c" 2>&1 | grep -o '"jwtSecret":"[^"]*"')"
t0=$(date +%s); docker compose -f $f stop 2>/dev/null; t1=$(date +%s)
echo "stopped in $((t1 - t0)) s: $(docker logs "$c" 2>&1 | grep -o 'shutdown: [a-z]*' | tr '\n' ' ')"
docker compose -f $f down 2>/dev/null
rm -rf deploy/secrets
