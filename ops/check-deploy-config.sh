#!/usr/bin/env bash
set -euo pipefail

missing=()
for setting in DAKLY_REGISTRY DEPLOY_HOST DEPLOY_HOST_KEY DEPLOY_USER DEPLOY_SSH_KEY; do
  if [[ -z "${!setting:-}" ]]; then
    missing+=("$setting")
  fi
done

if (( ${#missing[@]} > 0 )); then
  printf 'Missing deployment configuration: %s\n' "${missing[*]}" >&2
  exit 1
fi
