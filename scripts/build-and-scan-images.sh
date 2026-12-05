#!/usr/bin/env bash
set -euo pipefail

prefix="${1:?usage: build-and-scan-images.sh <image-prefix> <tag> [reports-dir]}"
tag="${2:?usage: build-and-scan-images.sh <image-prefix> <tag> [reports-dir]}"
scanner_dir="$(mktemp -d)"
trap 'rm -rf "$scanner_dir"' EXIT
reports_dir="${3:-$scanner_dir}"
mkdir -p "$reports_dir"

grype_release=0.122.1
artifact="grype_${grype_release}_linux_amd64.tar.gz"
checksum=f1ba7e2917ee1395618de20a98da0aa7c0fb1788927797651047c50502a37538
curl --fail --silent --show-error --location --max-time 180 \
  "https://github.com/anchore/grype/releases/download/v${grype_release}/${artifact}" \
  --output "$scanner_dir/$artifact"
printf '%s  %s\n' "$checksum" "$scanner_dir/$artifact" | sha256sum --check --status
tar --extract --gzip --file "$scanner_dir/$artifact" --directory "$scanner_dir" grype
# Alpine has no fixed busybox for these yet (5 Dec 2026), and its font packages require busybox.
# Remove each entry once a fixed busybox is published.
cat >"$scanner_dir/grype.yml" <<'YAML'
ignore:
  - vulnerability: CVE-2026-38753
    package: { name: busybox }
  - vulnerability: CVE-2026-38753
    package: { name: busybox-binsh }
  - vulnerability: CVE-2026-38753
    package: { name: ssl_client }
  - vulnerability: CVE-2026-38754
    package: { name: busybox }
  - vulnerability: CVE-2026-38754
    package: { name: busybox-binsh }
  - vulnerability: CVE-2026-38754
    package: { name: ssl_client }
  - vulnerability: CVE-2026-38755
    package: { name: busybox }
  - vulnerability: CVE-2026-38755
    package: { name: busybox-binsh }
  - vulnerability: CVE-2026-38755
    package: { name: ssl_client }
YAML

reports=()
for target in api worker web migrate; do
  image="${prefix}-${target}:${tag}"
  echo "Building and scanning $image"
  docker build --pull --target "$target" -f deploy/Dockerfile -t "$image" .
  if [ "$target" = web ]; then
    docker run --rm --network none -i --entrypoint node "$image" --input-type=module < ops/test/check-web-image-routes.mjs
  fi
  report="$reports_dir/$target.json"
  "$scanner_dir/grype" --config "$scanner_dir/grype.yml" "docker:$image" --output json >"$report"
  reports+=("$report")
done
node scripts/check-release-scan.mjs "${reports[@]}"
