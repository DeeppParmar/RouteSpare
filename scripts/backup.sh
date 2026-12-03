#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${1:-./backups}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="$BACKUP_DIR/routesphere-$STAMP.sql"

if [ -n "${DATABASE_URL:-}" ]; then
  pg_dump "$DATABASE_URL" > "$OUT_FILE"
else
  docker compose exec -T postgres pg_dump -U routesphere routesphere > "$OUT_FILE"
fi

sha256sum "$OUT_FILE" > "$OUT_FILE.sha256"
echo "Backup written to $OUT_FILE"
