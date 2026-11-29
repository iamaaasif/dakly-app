#!/usr/bin/env bash
# Deploy one image tag to this host: pull, migrate, restart, check health.
# If the new version is not healthy, put the last good tag back.
# Usage: ops/deploy.sh <image-tag>
set -euo pipefail

tag="${1:?usage: deploy.sh <image-tag>}"
dir="${DAKLY_DIR:-/opt/dakly}"
health_url="${DAKLY_HEALTH_URL:-http://127.0.0.1:4000/health}"
attempts="${DAKLY_HEALTH_ATTEMPTS:-30}"
state="$dir/state"
compose=(docker compose -f "$dir/compose.yml" --project-directory "$dir")

mkdir -p "$state"
exec 9>"$state/deploy.lock"
flock -n 9 || { echo "another deploy is running" >&2; exit 1; }

# The compose file reads the tag; every compose call below sees it.
export DAKLY_TAG
export DAKLY_REGISTRY="${DAKLY_REGISTRY:?set DAKLY_REGISTRY to the registry path}"

wait_until_healthy() {
  for ((i = 1; i <= attempts; i++)); do
    if curl -fsS --max-time 3 "$health_url" >/dev/null 2>&1; then return 0; fi
    sleep 2
  done
  return 1
}

current="$(cat "$state/current-tag" 2>/dev/null || true)"

DAKLY_TAG="$tag"
"${compose[@]}" pull api worker web migrate

# Migrations only add: the previous version must still run against the new schema.
if ! "${compose[@]}" --profile migrate run --rm migrate; then
  echo "migration failed, nothing was restarted" >&2
  exit 1
fi

"${compose[@]}" up -d --remove-orphans api worker web

if wait_until_healthy; then
  [ -n "$current" ] && echo "$current" >"$state/previous-tag"
  echo "$tag" >"$state/current-tag"
  echo "$(date -u +%FT%TZ) deployed $tag (was ${current:-none})" >>"$state/deploys.log"
  echo "deployed $tag"
  exit 0
fi

echo "$tag did not become healthy" >&2
if [ -n "$current" ]; then
  DAKLY_TAG="$current"
  "${compose[@]}" up -d api worker web
  echo "$(date -u +%FT%TZ) failed $tag, restored $current" >>"$state/deploys.log"
  echo "restored $current" >&2
fi
exit 1
