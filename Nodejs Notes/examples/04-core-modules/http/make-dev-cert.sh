#!/bin/sh
# Creates a self-signed certificate for localhost, for local testing only.
dir="${CERT_DIR:-/tmp/dev-cert}"
mkdir -p "$dir"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 30 \
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1" \
  -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null && echo "certificate in $dir"
