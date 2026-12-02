#!/bin/sh
# file: demos/docker-signals.sh    How the CMD form decides whether "docker stop" is graceful. Needs shop-api:1.4.0.
env='-e DATABASE_URL=postgres://u:p@db/shop -e JWT_SECRET=0123456789abcdef0123456789abcdef -e READINESS_DELAY_MS=500'
plain='require("http").createServer((q, s) => s.end("ok")).listen(3000)'   # a server with no SIGTERM handler

run() {  # run <label> <docker run options and command...>
  label=$1; shift
  docker run -d --name sig $env "$@" >/dev/null; sleep 2
  pid1=$(docker exec sig sh -c 'tr "\0" " " < /proc/1/cmdline' | cut -c1-22)
  t0=$(date +%s.%N); docker stop sig >/dev/null; t1=$(date +%s.%N)
  code=$(docker inspect -f '{{.State.ExitCode}}' sig)
  logs=$(docker logs sig 2>&1)
  shutdown=none; echo "$logs" | grep -q 'shutdown: started' && shutdown=started
  echo "$logs" | grep -q 'shutdown: complete' && shutdown=complete
  printf '%-32s %-22s %5.1fs  %-4s %s\n' "$label" "$pid1" "$(echo "$t1 - $t0" | bc)" "$code" "$shutdown"
  docker rm sig >/dev/null
}

printf '%-32s %-22s %6s  %-4s %s\n' 'How the container starts' 'PID 1 is' 'stop' 'exit' 'app shutdown'
run 'CMD ["node","src/server.js"]'     shop-api:1.4.0
run 'CMD node src/server.js'          shop-api:1.4.0 sh -c 'node src/server.js'
run 'CMD node src/server.js && ...'   shop-api:1.4.0 sh -c 'node src/server.js && echo stopped'
run 'CMD npm start'                    shop-api:1.4.0 npm start
run 'CMD node --run start'             shop-api:1.4.0 node --run start
run 'no handler, node as PID 1'        shop-api:1.4.0 node -e "$plain"
run 'no handler, docker run --init'    --init shop-api:1.4.0 node -e "$plain"
