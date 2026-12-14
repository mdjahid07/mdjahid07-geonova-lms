#!/usr/bin/env bash
# Generates the RS256 keypair used to sign/verify JWT access tokens.
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/keys"
mkdir -p "$DIR"
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$DIR/jwt-private.pem"
openssl rsa -pubout -in "$DIR/jwt-private.pem" -out "$DIR/jwt-public.pem"
chmod 600 "$DIR/jwt-private.pem"
echo "JWT keys written to $DIR"
