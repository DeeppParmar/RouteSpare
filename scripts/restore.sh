#!/usr/bin/env bash
set -euo pipefail

DUMP_FILE="${1:?Usage: restore.sh <path-to-sql-dump>}"
if [ -f "$DUMP_FILE.sha256" ]; then
  sha256sum -c "$DUMP_FILE.sha256"
fi

if [ -n "${DATABASE_URL:-}" ]; then
  psql "$DATABASE_URL" < "$DUMP_FILE"
else
  docker compose exec -T postgres psql -U routesphere -d routesphere < "$DUMP_FILE"
fi

echo "Restored database from $DUMP_FILE"
