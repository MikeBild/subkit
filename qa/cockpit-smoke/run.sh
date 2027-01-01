#!/usr/bin/env bash
set -euo pipefail
umask 077
export QA_RUNTIME=${QA_RUNTIME:-"$PWD/.runtime"}
export QA_PROJECT=${QA_PROJECT:-subkit-cockpit-golden}
export QA_BASE="http://127.0.0.1:${SUBKIT_HOST_PORT:-3000}"
mkdir -p "$QA_RUNTIME/evidence"
: "${SUBKIT_IMAGE:?resolved release image required}"
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
bash qa/release.sh docker-compose.yml
compose=(docker compose -p "$QA_PROJECT" -f "$QA_RUNTIME/docker-compose.yml")
cleanup() {
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events > "$QA_RUNTIME/evidence/engine.jsonl" || true
  "${compose[@]}" down --volumes --remove-orphans >/dev/null || true
}
trap cleanup EXIT
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up --detach --wait --wait-timeout 360
node qa/cockpit-smoke/fixture.mjs
export QA_CHROMIUM_EXECUTABLE="${QA_CHROMIUM_EXECUTABLE:?Chromium executable required}"
node qa/cockpit-smoke/journey.mjs
rm -f "$QA_RUNTIME/cockpit-golden.json"
