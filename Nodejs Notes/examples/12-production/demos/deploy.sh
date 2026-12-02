#!/bin/sh
# file: demos/deploy.sh    Deploys v1.5.0 over v1.4.0 while 20 clients send requests, two ways. Run from 12-production/.
set -e
DOCKER_BUILDKIT=0 docker build -q -t shop-api:1.5.0 --build-arg APP_VERSION=1.5.0 . >/dev/null 2>&1
env='-e DATABASE_URL=postgres://u:p@db/shop -e JWT_SECRET=0123456789abcdef0123456789abcdef -e LOG_LEVEL=warn -e READINESS_DELAY_MS=0'
cleanup() { docker rm -f lb blue green >/dev/null 2>&1 || true; docker network rm deploynet >/dev/null 2>&1 || true; }
app() { docker run -d --name "$1" --network deploynet $env "shop-api:$2" >/dev/null; }
wait_ready() { until docker exec "$1" node -e "fetch('http://127.0.0.1:3000/readyz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))" 2>/dev/null; do sleep 0.2; done; }
live() { docker exec lb sh -c "echo 'set \$live $1;' > /etc/nginx/live.conf && nginx -s reload 2>/dev/null"; }

start_v1() {
  cleanup; docker network create deploynet >/dev/null
  app blue 1.4.0; wait_ready blue
  docker run -d --name lb --network deploynet -v "$PWD/deploy/nginx.conf:/etc/nginx/nginx.conf:ro" nginx:1.29-alpine \
    sh -c "echo 'set \$live blue;' > /etc/nginx/live.conf && exec nginx -g 'daemon off;'" >/dev/null
  sleep 1
}
load() {  # 20 connections for 10 s, in the background; prints totals when done
  docker run --rm --network deploynet -v "$PWD:/app" -w /app node:26-bookworm-slim \
    node node_modules/autocannon/autocannon.js -c 20 -d 10 -j http://lb/products 2>/dev/null |
    node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const r=JSON.parse(s);console.log('   requests '+r.requests.total+', failed '+(r.non2xx+r.errors)+' ('+r.non2xx+' non-2xx, '+r.errors+' errors)')})" &
}
version() { docker run --rm --network deploynet node:26-bookworm-slim node -e "fetch('http://lb/version').then(r => r.json()).then(v => console.log('   live version now:', v.version))"; }

echo "== Recreate: stop the old version, then start the new one"
start_v1; load; sleep 3
docker stop blue >/dev/null; docker rm blue >/dev/null
app blue 1.5.0                                     # same name, new version
wait; version

echo "== Blue-green: start green next to blue, switch the load balancer, then stop blue"
start_v1; load; sleep 3
app green 1.5.0; wait_ready green                  # nothing reaches green until it is ready
live green                                         # nginx reload: new requests go to green, old workers finish theirs
sleep 1; docker stop blue >/dev/null               # graceful: blue finishes anything still in flight
wait; version
cleanup
