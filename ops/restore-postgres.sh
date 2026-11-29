#!/usr/bin/env bash
# Restore a backup into a database you name. Used for the quarterly drill and for
# real recovery. It never reads the production URL, and refuses to run against it.
# Usage: ops/restore-postgres.sh <latest|backup-key> <target-database-url>
# Needs: BACKUP_AGE_IDENTITY_FILE, BACKUP_BUCKET, BACKUP_ENDPOINT, bucket credentials.
set -euo pipefail

which="${1:?usage: restore-postgres.sh <latest|backup-key> <target-database-url>}"
target="${2:?usage: restore-postgres.sh <latest|backup-key> <target-database-url>}"
: "${BACKUP_AGE_IDENTITY_FILE:?}" "${BACKUP_BUCKET:?}" "${BACKUP_ENDPOINT:?}"
s3=(aws s3 --endpoint-url "$BACKUP_ENDPOINT")

for protected in "${DATABASE_URL:-}" "${DATABASE_ADMIN_URL:-}"; do
  if [ -n "$protected" ] && [ "$target" = "$protected" ]; then
    echo "refusing to restore over the database in DATABASE_URL or DATABASE_ADMIN_URL" >&2
    exit 1
  fi
done

if [ "$which" = latest ]; then
  name="$("${s3[@]}" ls "s3://$BACKUP_BUCKET/postgres/" | awk '{print $4}' | grep -E '^dakly-.*\.dump\.age$' | sort | tail -n 1)"
  [ -n "$name" ] || { echo "no backups found" >&2; exit 1; }
  which="postgres/$name"
fi

echo "restoring $which"
started="$(date +%s)"
"${s3[@]}" cp "s3://$BACKUP_BUCKET/$which" - \
  | age --decrypt --identity "$BACKUP_AGE_IDENTITY_FILE" \
  | pg_restore --no-owner --clean --if-exists --exit-on-error --dbname "$target"

# The drill record needs this number.
echo "restored $which in $(($(date +%s) - started)) seconds"
