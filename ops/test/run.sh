#!/usr/bin/env bash
# Runs the ops scripts against stand-in docker, curl, aws, pg_dump and pg_restore.
# age is real, so the encrypt and decrypt round trip is checked. Needs age and age-keygen.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
ops="$here/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
bin="$work/bin"
mkdir -p "$bin" "$work/dakly/state" "$work/bucket/postgres"
export PATH="$bin:$PATH"
failures=0

check() { # name, expected, actual
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; failures=$((failures + 1)); fi
}

# The SSH workflow checks its configuration before touching the deployment host.
preflight() {
  env -i PATH="$PATH" "$@" bash "$ops/check-deploy-config.sh"
}
deploy_settings=(
  'DAKLY_REGISTRY=registry.test'
  'DEPLOY_HOST=staging.test'
  'DEPLOY_HOST_KEY=fixture-host-key'
  'DEPLOY_USER=fixture-user'
  'DEPLOY_SSH_KEY=fixture-private-key'
)
missing=$(preflight "${deploy_settings[@]:0:4}" 2>&1) && status=0 || status=$?
check "deploy preflight refuses a missing SSH key" "1" "$status"
check "deploy preflight names missing configuration" "Missing deployment configuration: DEPLOY_SSH_KEY" "$missing"
check "deploy preflight accepts fixture configuration" "" "$(preflight "${deploy_settings[@]}")"
preflight "${deploy_settings[@]}" >/dev/null && status=0 || status=$?
check "deploy preflight succeeds with complete configuration" "0" "$status"

# docker records "<tag> <args>"; "run" fails when FAIL_MIGRATE is set.
cat >"$bin/docker" <<'STUB'
#!/usr/bin/env bash
echo "$DAKLY_TAG $*" >>"$WORK/docker.log"
if [[ "$*" == *" run "* && -n "${FAIL_MIGRATE:-}" ]]; then exit 1; fi
STUB
# curl succeeds only when the running tag is listed in HEALTHY_TAGS.
cat >"$bin/curl" <<'STUB'
#!/usr/bin/env bash
last="$(grep -v ' pull ' "$WORK/docker.log" | tail -n 1 | cut -d' ' -f1)"
[[ " $HEALTHY_TAGS " == *" $last "* ]]
STUB
cat >"$bin/sleep" <<'STUB'
#!/usr/bin/env bash
STUB
# aws keeps a bucket in $WORK/bucket: cp from a file or "-" and to "-", ls and rm.
cat >"$bin/aws" <<'STUB'
#!/usr/bin/env bash
args=("$@"); i=0
[ "${args[1]}" = --endpoint-url ] && i=3 || i=1
cmd="${args[$i]}"; shift_to=$((i + 1))
path() { echo "$WORK/bucket/${1#s3://*/}"; }
case "$cmd" in
  cp) src="${args[$shift_to]}"; dest="${args[$((shift_to + 1))]}"
      if [ "$src" = - ]; then cat >"$(path "$dest")"
      elif [[ "$src" == s3://* ]]; then cat "$(path "$src")"
      else cat "$src" >"$(path "$dest")"; fi ;;
  ls) for f in "$WORK/bucket/postgres/"*; do echo "2026-01-01 00:00:00 1 $(basename "$f")"; done ;;
  rm) rm "$(path "${args[$shift_to]}")" ;;
esac
STUB
cat >"$bin/pg_dump" <<'STUB'
#!/usr/bin/env bash
echo "dump of $*"
[ -z "${FAIL_DUMP:-}" ] || { echo "partial" ; exit 1; }
STUB
cat >"$bin/pg_restore" <<'STUB'
#!/usr/bin/env bash
cat >"$WORK/restored.txt"
STUB
chmod +x "$bin"/*
export WORK="$work"

export DAKLY_DIR="$work/dakly" DAKLY_REGISTRY=registry.test/dakly DAKLY_HEALTH_ATTEMPTS=2

# Deploy a, then b, then a bad c that must fall back to b.
HEALTHY_TAGS="a b" "$ops/deploy.sh" a >/dev/null
HEALTHY_TAGS="a b" "$ops/deploy.sh" b >/dev/null
check "current tag after two deploys" "b" "$(cat "$work/dakly/state/current-tag")"
check "previous tag after two deploys" "a" "$(cat "$work/dakly/state/previous-tag")"

HEALTHY_TAGS="a b" "$ops/deploy.sh" c >/dev/null 2>&1 && status=0 || status=$?
check "unhealthy deploy exits non-zero" "1" "$status"
check "unhealthy deploy keeps current tag" "b" "$(cat "$work/dakly/state/current-tag")"
check "unhealthy deploy puts b back" "b" "$(tail -n 1 "$work/docker.log" | cut -d' ' -f1)"

: >"$work/docker.log"
FAIL_MIGRATE=1 HEALTHY_TAGS="a b d" "$ops/deploy.sh" d >/dev/null 2>&1 && status=0 || status=$?
check "failed migration exits non-zero" "1" "$status"
check "failed migration restarts nothing" "0" "$(grep -c ' up ' "$work/docker.log" || true)"

# Rollback to a that is not healthy must bring b back.
HEALTHY_TAGS="b" "$ops/rollback.sh" >/dev/null 2>&1 && status=0 || status=$?
check "unhealthy rollback exits non-zero" "1" "$status"
check "unhealthy rollback keeps current tag" "b" "$(cat "$work/dakly/state/current-tag")"
check "unhealthy rollback puts b back" "b" "$(tail -n 1 "$work/docker.log" | cut -d' ' -f1)"

HEALTHY_TAGS="a b" "$ops/rollback.sh" >/dev/null
check "rollback current tag" "a" "$(cat "$work/dakly/state/current-tag")"
check "rollback previous tag" "b" "$(cat "$work/dakly/state/previous-tag")"

# Backup and restore round trip, and 30 day retention.
age-keygen -o "$work/key.txt" 2>/dev/null
export BACKUP_AGE_RECIPIENT="$(age-keygen -y "$work/key.txt")" BACKUP_AGE_IDENTITY_FILE="$work/key.txt"
export BACKUP_BUCKET=bucket BACKUP_ENDPOINT=https://r2.test DATABASE_ADMIN_URL=postgres://admin/prod
touch "$work/bucket/postgres/dakly-20260101T000000Z.dump.age" "$work/bucket/postgres/dakly-20260210T000000Z.dump.age"
BACKUP_NOW="2026-02-20 03:00:00 UTC" "$ops/backup-postgres.sh" >/dev/null
check "old backup deleted" "no" "$([ -e "$work/bucket/postgres/dakly-20260101T000000Z.dump.age" ] && echo yes || echo no)"
check "recent backup kept" "yes" "$([ -e "$work/bucket/postgres/dakly-20260210T000000Z.dump.age" ] && echo yes || echo no)"

before="$(ls "$work/bucket/postgres" | wc -l)"
FAIL_DUMP=1 BACKUP_NOW="2026-02-21 03:00:00 UTC" "$ops/backup-postgres.sh" >/dev/null 2>&1 && status=0 || status=$?
check "failed dump exits non-zero" "yes" "$([ "$status" -ne 0 ] && echo yes || echo no)"
check "failed dump leaves no new object" "$before" "$(ls "$work/bucket/postgres" | wc -l)"

"$ops/restore-postgres.sh" latest postgres://restore-host/restore >/dev/null
check "restore returns the dumped bytes" "dump of --format=custom --no-owner postgres://admin/prod" "$(cat "$work/restored.txt")"

DATABASE_ADMIN_URL=postgres://admin/prod "$ops/restore-postgres.sh" latest postgres://admin/prod >/dev/null 2>&1 && status=0 || status=$?
check "restore refuses the production database" "1" "$status"

[ "$failures" -eq 0 ] && echo "all passed"
exit "$failures"
