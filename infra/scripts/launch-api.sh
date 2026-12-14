#!/bin/sh
set -eu
umask 077
if [ ! -s /app/keys/private.pem ]; then
 openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out /app/keys/new.pem
 mv /app/keys/new.pem /app/keys/private.pem
fi
openssl pkey -in /app/keys/private.pem -pubout -out /app/keys/public.pem
cd /app/apps/api
node_modules/.bin/prisma migrate deploy
node_modules/.bin/ts-node prisma/seed.ts
unset SEED_ADMIN_PASSWORD
exec node dist/src/main.js
