#!/usr/bin/env bash
set -euo pipefail

prefix="${1:?usage: build-and-scan-images.sh <image-prefix> <tag>}"
tag="${2:?usage: build-and-scan-images.sh <image-prefix> <tag>}"
scanner_dir="$(mktemp -d)"
trap 'rm -rf "$scanner_dir"' EXIT

grype_release=0.122.1
artifact="grype_${grype_release}_linux_amd64.tar.gz"
checksum=f1ba7e2917ee1395618de20a98da0aa7c0fb1788927797651047c50502a37538
curl --fail --silent --show-error --location --max-time 180 \
  "https://github.com/anchore/grype/releases/download/v${grype_release}/${artifact}" \
  --output "$scanner_dir/$artifact"
printf '%s  %s\n' "$checksum" "$scanner_dir/$artifact" | sha256sum --check --status
tar --extract --gzip --file "$scanner_dir/$artifact" --directory "$scanner_dir" grype
printf 'ignore: []\n' >"$scanner_dir/grype.yml"

for target in api worker web migrate; do
  image="${prefix}-${target}:${tag}"
  echo "Building and scanning $image"
  docker build --pull --target "$target" -f deploy/Dockerfile -t "$image" .
  "$scanner_dir/grype" --config "$scanner_dir/grype.yml" "docker:$image" --output json >"$scanner_dir/scan.json"
  node scripts/check-release-scan.mjs "$scanner_dir/scan.json"
done
