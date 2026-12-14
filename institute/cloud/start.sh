#!/bin/sh
set -eu
umask 077
python manage.py migrate --noinput
python manage.py cloudinit
python manage.py check --deploy
if [ -n "${GMAIL_REFRESH_TOKEN:-}" ]; then
  (while true; do python manage.py deliver || echo "Mail queue deferred" >&2; sleep 45; done) &
fi
exec gunicorn config.wsgi:application --bind "0.0.0.0:${PORT:-10000}" --workers 1 --threads 3 --timeout 60 --max-requests 1000 --max-requests-jitter 120
