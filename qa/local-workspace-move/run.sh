#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
[[ "$(uname -s)" == Linux && "${GITHUB_ACTIONS:-}" != true ]]
cd "$(dirname "$0")/../.."
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
[[ -z "$(ls -A "$output")" ]]
export QA_RUNTIME
QA_RUNTIME=$(mktemp -d)
cleanup() {
  local status=$?
  if rm -rf -- "$QA_RUNTIME" && [[ ! -e "$QA_RUNTIME" ]]; then
    printf '%s\n' '{"runtime_removed":true}' > "$output/runtime-cleanup.json"
  else
    printf '%s\n' '{"runtime_removed":false}' > "$output/runtime-cleanup.json"
    status=1
  fi
  exit "$status"
}
trap cleanup EXIT
export QA_RELEASE_TAG=${QA_RELEASE_TAG:-$QA_PIN_TAG} QA_PROJECT="qa-local-move-${QA_RUNTIME##*.}"
QA_PROJECT=${QA_PROJECT,,}
GITHUB_OUTPUT="$QA_RUNTIME/resolver.out" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG" > "$output/release-verification.txt"
cp "$QA_RUNTIME/evidence/"{SHA256SUMS,SHA256SUMS.sig} "$output/"
export QA_RELEASE
QA_RELEASE=$(cat "$QA_RUNTIME/evidence/release.json")
export SUBKIT_IMAGE
SUBKIT_IMAGE=$(jq -er .engine_image <<<"$QA_RELEASE")
export SUBKIT_HOST_PORT SUBKIT_DB_PORT
read -r SUBKIT_HOST_PORT SUBKIT_DB_PORT < <(python3 - <<'PY'
import socket
with socket.socket() as engine, socket.socket() as postgres:
    for listener in (engine, postgres):
        listener.bind(("127.0.0.1", 0))
    print(engine.getsockname()[1], postgres.getsockname()[1])
PY
)
suite=${2:-local-workspace-move}
case "$suite" in local-workspace-move|local-workspace-operator) ;; *) exit 2 ;; esac
bash qa/cloud/operator-managed.sh "$suite" "$output"
