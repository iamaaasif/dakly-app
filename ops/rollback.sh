#!/usr/bin/env bash
# Put the previous image tag back. It does not undo migrations; see docs/operations.md.
# Usage: ops/rollback.sh
set -euo pipefail

dir="${DAKLY_DIR:-/opt/dakly}"
health_url="${DAKLY_HEALTH_URL:-http://127.0.0.1:4000/health}"
attempts="${DAKLY_HEALTH_ATTEMPTS:-30}"
state="$dir/state"

mkdir -p "$state"
exec 9>"$state/deploy.lock"
flock -n 9 || { echo "another deploy is running" >&2; exit 1; }

previous="$(cat "$state/previous-tag" 2>/dev/null || true)"
current="$(cat "$state/current-tag" 2>/dev/null || true)"
[ -n "$previous" ] || { echo "no previous tag recorded, nothing to roll back to" >&2; exit 1; }

export DAKLY_TAG="$previous"
export DAKLY_REGISTRY="${DAKLY_REGISTRY:?set DAKLY_REGISTRY to the registry path}"
docker compose -f "$dir/compose.yml" --project-directory "$dir" up -d api worker web

for ((i = 1; i <= attempts; i++)); do
  if curl -fsS --max-time 3 "$health_url" >/dev/null 2>&1; then
    echo "$previous" >"$state/current-tag"
    echo "$current" >"$state/previous-tag"
    echo "$(date -u +%FT%TZ) rolled back $current to $previous" >>"$state/deploys.log"
    echo "rolled back to $previous"
    exit 0
  fi
  sleep 2
done

echo "$previous did not become healthy" >&2
if [ -n "$current" ]; then
  DAKLY_TAG="$current"
  docker compose -f "$dir/compose.yml" --project-directory "$dir" up -d api worker web
  echo "$(date -u +%FT%TZ) rollback to $previous failed, restored $current" >>"$state/deploys.log"
  echo "restored $current" >&2
fi
exit 1
