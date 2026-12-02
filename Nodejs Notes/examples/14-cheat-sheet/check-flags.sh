#!/bin/sh
# Confirms that every flag and npm command in the cheat sheet exists on this Node version.
flags='--watch --watch-path --env-file --env-file-if-exists --run --test --test-only --test-name-pattern
--test-reporter --test-concurrency --experimental-test-coverage --inspect --inspect-brk --enable-source-maps
--max-old-space-size --cpu-prof --heap-prof --heapsnapshot-signal --heapsnapshot-near-heap-limit
--report-on-signal --report-on-fatalerror --report-uncaught-exception --report-directory --permission
--allow-fs-read --allow-fs-write --allow-child-process --allow-worker --trace-warnings --unhandled-rejections
--no-strip-types --import --require --input-type --stack-trace-limit --title --check --eval --print'
help=$(node --help; node --v8-options)
missing=0
for f in $flags; do echo "$help" | grep -q -- "$f\b" || { echo "missing flag: $f"; missing=$((missing + 1)); }; done
for c in ci install audit outdated ls explain pkg query exec run update dedupe prune publish pack version; do
  npm help "$c" >/dev/null 2>&1 || npm "$c" --help >/dev/null 2>&1 || { echo "missing npm command: $c"; missing=$((missing + 1)); }
done
echo "node $(node -v), npm $(npm -v): $(echo $flags | wc -w) flags checked, $missing missing"
