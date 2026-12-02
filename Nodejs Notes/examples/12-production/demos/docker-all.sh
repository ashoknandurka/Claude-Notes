#!/bin/sh
# file: demos/docker-all.sh    All Docker demos, in order. Run on the host from 12-production/ (needs Docker and node_modules).
cd "$(dirname "$0")/.." || exit 1
for d in docker-image docker-signals compose deploy troubleshoot; do echo "######## demos/$d.sh"; sh "demos/$d.sh"; echo; done
