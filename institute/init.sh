#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname geonova --set=pw="$APP_PASSWORD" <<'SQL'
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE ROLE geonova LOGIN PASSWORD :'pw';
CREATE SCHEMA institute AUTHORIZATION geonova;
ALTER ROLE geonova SET search_path TO institute,public;
SQL
