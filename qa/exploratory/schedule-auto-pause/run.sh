#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
: "${QA_RUN_PARENT:?Set a scratch parent}" "${QA_PLAYWRIGHT_MODULE:?Set the installed Playwright module path}"
directory="$PWD/qa/exploratory/schedule-auto-pause"
mkdir -p "$QA_RUN_PARENT"
export QA_RUNTIME
QA_RUNTIME=$(mktemp -d "$QA_RUN_PARENT/schedule-auto-pause.XXXXXXXX")
suffix=${QA_RUNTIME##*.}
printf 'Run directory: %s\n' "$QA_RUNTIME"
date -u +%FT%TZ > "$QA_RUNTIME/start"
export GITHUB_OUTPUT="$QA_RUNTIME/release-output"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
export QA_RELEASE
QA_RELEASE=$(sed -n 's/^release=//p' "$GITHUB_OUTPUT")
printf '%s\n' "$QA_RELEASE" > "$QA_RUNTIME/release.json"
if [[ -n "${QA_MOVE_PG_ROOT:-}" && "${1:-}" == --critical-notification ]]; then
  export QA_PROJECT="subkit-schedule-${suffix,,}" QA_RELEASE_TAG=$QA_PIN_TAG SUBKIT_IMAGE
  SUBKIT_IMAGE=$(jq -er .engine_image "$QA_RUNTIME/release.json")
  export SUBKIT_HOST_PORT SUBKIT_DB_PORT
  read -r SUBKIT_HOST_PORT SUBKIT_DB_PORT < <(python3 - <<'PYTHON'
import socket
with socket.socket() as a, socket.socket() as b:
    for listener in (a,b):
        listener.bind(("127.0.0.1",0))
    print(a.getsockname()[1], b.getsockname()[1])
PYTHON
)
  trap 'rm -f "$QA_RUNTIME/key"; date -u +%FT%TZ > "$QA_RUNTIME/end"' EXIT
  bash qa/cloud/operator-managed.sh schedule-auto-pause "$QA_RUNTIME/portable-evidence"
  exit
fi
python3 qa/release.py download docker-compose.yml
python3 qa/release.py download subkit-linux-x64
export QA_CLI="$QA_RUNTIME/subkit-linux-x64"
chmod +x "$QA_CLI"
export SUBKIT_IMAGE SUBKIT_DB_PASSWORD MASTER_KEY SUBKIT_BOOTSTRAP_KEY
SUBKIT_IMAGE=$(jq -r .engine_image "$QA_RUNTIME/release.json")
SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
MASTER_KEY=$(openssl rand -hex 32)
SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_HOST_PORT=${SUBKIT_HOST_PORT:-39076} SUBKIT_DB_PORT=${SUBKIT_DB_PORT:-35476}
export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT"
printf '%s\n' "$QA_BASE" > "$QA_RUNTIME/origin"
compose=(docker compose -p "subkit-schedule-${suffix,,}" -f "$QA_RUNTIME/docker-compose.yml" -f qa/exploratory/notifications/compose.yml)
workers=()
cleanup() {
  for pid in "${workers[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then kill "$pid" || true; fi
  done
  rm -f "$QA_RUNTIME/key"
  "${compose[@]}" down --volumes
  date -u +%FT%TZ > "$QA_RUNTIME/end"
}
trap cleanup EXIT
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180
actual=$(docker inspect "$("${compose[@]}" ps -q engine)" --format '{{.Image}}')
test "$actual" = "$(jq -r .engine_config_digest "$QA_RUNTIME/release.json")"
printf '%s\n' "$actual" > "$QA_RUNTIME/observed-engine-config-digest"
node qa/smoke.mjs bootstrap cockpit
if [[ "${1:-}" == --with-adjacent ]]; then
  node "$directory/journey.mjs" --expiry &
  workers+=("$!")
  node "$directory/scoped-key.mjs" &
  workers+=("$!")
fi
result=0
primary_args=()
if [[ "${1:-}" == --critical-notification ]]; then primary_args+=(--critical-notification); fi
node "$directory/journey.mjs" "${primary_args[@]}" || result=$?
if [[ -f "$QA_RUNTIME/journey.jsonl" ]]; then
  node "$directory/verify-receipts.mjs" || result=1
fi
for pid in "${workers[@]}"; do wait "$pid" || result=1; done
workers=()
exit "$result"
