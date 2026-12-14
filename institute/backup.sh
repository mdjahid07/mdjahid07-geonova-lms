#!/bin/sh
set -eu
umask 077
mkdir -p /backups
while true; do
  name=$(date -u +%Y%m%dT%H%M%SZ)
  dir=/backups/$name
  mkdir "$dir.partial"
  pg_dump -Fc -f "$dir.partial/db.dump"
  pg_restore --list "$dir.partial/db.dump" >/dev/null
  tar czf "$dir.partial/private.tar.gz" -C /private .
  mv "$dir.partial" "$dir"
  find /backups -mindepth 1 -maxdepth 1 -type d -name '20*T*Z' -mtime +13 -exec rm -rf {} +
  sleep 86400
done
