#!/usr/bin/env bash
# ServiceDesk backup (Ubuntu): database dump + attachments archive.
# Usage:  ./backup.sh
# Optional settings: BACKUP_DIR=/path  RETENTION_DAYS=14
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$HOME/servicedesk-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
PREFIX="${BACKUP_PREFIX:-}"   # restore.sh uses "prerestore-" for its safety backup

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

cd "$PROJECT_DIR"
umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
DB_FILE="$BACKUP_DIR/${PREFIX}db-$STAMP.dump"
FILES_FILE="$BACKUP_DIR/${PREFIX}attachments-$STAMP.tar.gz"
trap 'rm -f "$DB_FILE.part" "$FILES_FILE.part"' EXIT

# 1. Database (custom format), checked after writing
log "Dumping the database..."
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DB_FILE.part"
docker compose exec -T postgres pg_restore --list < "$DB_FILE.part" > /dev/null
mv "$DB_FILE.part" "$DB_FILE"

# 2. Attachments (tar exit code 1 only means a file changed while reading)
log "Archiving the attachments..."
rc=0
docker compose exec -T backend tar czf - -C /data/attachments . > "$FILES_FILE.part" || rc=$?
if [ "$rc" -gt 1 ]; then
  log "ERROR: the attachments archive failed (code $rc)"
  exit 1
fi
gzip -t "$FILES_FILE.part"
mv "$FILES_FILE.part" "$FILES_FILE"

# 3. Remove backups older than the retention period
find "$BACKUP_DIR" -maxdepth 1 -type f \
  \( -name '*db-*.dump' -o -name '*attachments-*.tar.gz' \) \
  -mtime +"$RETENTION_DAYS" -delete

log "Backup OK: $(basename "$DB_FILE") ($(du -h "$DB_FILE" | cut -f1)), $(basename "$FILES_FILE") ($(du -h "$FILES_FILE" | cut -f1))"
