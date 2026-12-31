#!/usr/bin/env bash
set -euo pipefail
umask 077
export QA_RUNTIME=${QA_RUNTIME:-"$PWD/.runtime"}
export QA_PROJECT=${QA_PROJECT:-subkit-qa-interop}
export QA_BASE="http://127.0.0.1:${SUBKIT_HOST_PORT:-3000}"
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
mkdir -p "$QA_RUNTIME/evidence"
: "${SUBKIT_IMAGE:?resolved release image required}"
bash qa/release.sh docker-compose.yml
compose=(docker compose -p "$QA_PROJECT" -f "$QA_RUNTIME/docker-compose.yml")
cleanup() {
  "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$QA_RUNTIME/evidence/containers.jsonl" || true
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events > "$QA_RUNTIME/evidence/engine.jsonl" || true
  "${compose[@]}" down --volumes --remove-orphans > /dev/null || true
}
trap cleanup EXIT
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up --detach --wait --wait-timeout 360
node qa/smoke.mjs bootstrap
export SUBKIT_API_KEY=$(cat "$QA_RUNTIME/key")
rm "$QA_RUNTIME/key"
printf '::add-mask::%s\n' "$SUBKIT_API_KEY"
interop_rc=0
node qa/interop.mjs || interop_rc=$?
catalog_rc=0
node qa/check-release-catalog.mjs || catalog_rc=$?
if (( interop_rc != 0 || catalog_rc != 0 )); then
  exit 1
fi
