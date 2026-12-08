#!/usr/bin/env bash
# Recreates the local test database and applies the auth shim + all migrations.
set -euo pipefail
cd "$(dirname "$0")/.."

DB_NAME="${DB_NAME:-jolt_test}"
export PGHOST=localhost PGUSER=postgres PGPASSWORD="${PGPASSWORD:-postgres}"

if ! pg_lsclusters 16 main 2>/dev/null | grep -q online; then
  pg_ctlcluster 16 main start
  sleep 1
fi
if ! psql -d postgres -tAc 'select 1' >/dev/null 2>&1; then
  su postgres -c "cd /tmp && psql -c \"alter user postgres password '${PGPASSWORD}'\"" >/dev/null
fi

psql -q -d postgres -c "drop database if exists ${DB_NAME} with (force)" -c "create database ${DB_NAME}"
psql -q -d "${DB_NAME}" -v ON_ERROR_STOP=1 \
  -c "create extension if not exists pgcrypto" \
  -c "create extension if not exists btree_gist" \
  -c "create extension if not exists citext"
psql -q -d "${DB_NAME}" -v ON_ERROR_STOP=1 -f supabase/shim/auth_shim.sql
for f in supabase/migrations/*.sql; do
  [ -e "$f" ] || continue
  psql -q -d "${DB_NAME}" -v ON_ERROR_STOP=1 -f "$f"
done
echo "db ${DB_NAME} ready"
