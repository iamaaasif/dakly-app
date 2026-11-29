#!/usr/bin/env bash
# Nightly logical dump: pg_dump, encrypt with age, upload to the backup bucket,
# then delete dumps older than the retention period. Run from cron or a timer.
# Needs: DATABASE_ADMIN_URL, BACKUP_AGE_RECIPIENT (public key), BACKUP_BUCKET,
# BACKUP_ENDPOINT, and AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY for the bucket.
set -euo pipefail

: "${DATABASE_ADMIN_URL:?}" "${BACKUP_AGE_RECIPIENT:?}" "${BACKUP_BUCKET:?}" "${BACKUP_ENDPOINT:?}"
retention_days="${BACKUP_RETENTION_DAYS:-30}"
now="${BACKUP_NOW:-now}"
s3=(aws s3 --endpoint-url "$BACKUP_ENDPOINT")

stamp="$(date -u -d "$now" +%Y%m%dT%H%M%SZ)"
key="postgres/dakly-$stamp.dump.age"

# Dump to a temp file first. A pipe straight into the upload would store a truncated
# dump under the newest name when pg_dump fails midway, and restore picks the newest.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
pg_dump --format=custom --no-owner "$DATABASE_ADMIN_URL" \
  | age --recipient "$BACKUP_AGE_RECIPIENT" >"$work/dump.age"
"${s3[@]}" cp "$work/dump.age" "s3://$BACKUP_BUCKET/$key"
echo "uploaded $key"

# Key names carry the UTC time, so a string compare finds the old ones.
cutoff="$(date -u -d "$now - $retention_days days" +%Y%m%dT%H%M%SZ)"
"${s3[@]}" ls "s3://$BACKUP_BUCKET/postgres/" | awk '{print $4}' | while read -r name; do
  [[ "$name" =~ ^dakly-([0-9]{8}T[0-9]{6}Z)\.dump\.age$ ]] || continue
  if [[ "${BASH_REMATCH[1]}" < "$cutoff" ]]; then
    "${s3[@]}" rm "s3://$BACKUP_BUCKET/postgres/$name"
    echo "deleted $name"
  fi
done
