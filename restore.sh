#!/usr/bin/env bash
# ServiceDesk restore (Ubuntu): REPLACES the database and the attachments.
# Usage:  ./restore.sh latest
#         ./restore.sh <db-file.dump> <attachments-file.tar.gz>
# Add --yes to skip the confirmation question.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$HOME/servicedesk-backups}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }
usage() { echo "Usage: $0 [--yes] latest | <db-file.dump> <attachments-file.tar.gz>"; exit 1; }

ASSUME_YES=no
ARGS=()
for a in "$@"; do
  case "$a" in
    --yes) ASSUME_YES=yes ;;
    *) ARGS+=("$a") ;;
  esac
done

if [ "${#ARGS[@]}" -eq 1 ] && [ "${ARGS[0]}" = "latest" ]; then
  DB_FILE="$(ls -1t "$BACKUP_DIR"/db-*.dump 2>/dev/null | head -n1 || true)"
  FILES_FILE="$(ls -1t "$BACKUP_DIR"/attachments-*.tar.gz 2>/dev/null | head -n1 || true)"
elif [ "${#ARGS[@]}" -eq 2 ]; then
  DB_FILE="${ARGS[0]}"
  FILES_FILE="${ARGS[1]}"
else
  usage
fi

[ -n "$DB_FILE" ] && [ -f "$DB_FILE" ] || { echo "Database backup not found: $DB_FILE"; exit 1; }
[ -n "$FILES_FILE" ] && [ -f "$FILES_FILE" ] || { echo "Attachments backup not found: $FILES_FILE"; exit 1; }
DB_FILE="$(realpath "$DB_FILE")"
FILES_FILE="$(realpath "$FILES_FILE")"

cd "$PROJECT_DIR"

# Check both files before touching anything
docker compose exec -T postgres pg_restore --list < "$DB_FILE" > /dev/null \
  || { echo "The database file is not a valid dump"; exit 1; }
gzip -t "$FILES_FILE" || { echo "The attachments file is not a valid archive"; exit 1; }

echo "Database    : $DB_FILE"
echo "Attachments : $FILES_FILE"
if [ "$ASSUME_YES" != "yes" ]; then
  read -r -p "This REPLACES the current database and attachments. Type RESTORE to continue: " answer
  [ "$answer" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
fi

# Safety copy of the current state (best effort)
log "Taking a safety backup of the current state..."
BACKUP_PREFIX="prerestore-" BACKUP_DIR="$BACKUP_DIR" "$PROJECT_DIR/backup.sh" \
  || log "WARNING: the safety backup failed; continuing"

log "Stopping web and backend..."
docker compose stop web backend

log "Recreating the database..."
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$POSTGRES_DB\" WITH (FORCE);" -c "CREATE DATABASE \"$POSTGRES_DB\" OWNER \"$POSTGRES_USER\";"'

log "Restoring the database..."
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error' < "$DB_FILE"

log "Restoring the attachments..."
docker compose run --rm --no-deps -T --entrypoint sh backend -c \
  'find /data/attachments -mindepth 1 -delete && tar xzf - -C /data/attachments' < "$FILES_FILE"

log "Starting the application..."
docker compose up -d --wait

log "Restore finished. Row counts:"
for t in employees admin_users tickets ticket_attachments; do
  n="$(docker compose exec -T postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -Atc \"select count(*) from $t\"")"
  echo "  $t: $n"
done
echo "Attachment files: $(docker compose exec -T backend sh -c 'find /data/attachments -type f | wc -l')"
echo "Now check in the browser: admin login, an old ticket, an old attachment, an employee login."
