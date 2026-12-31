#!/usr/bin/env bash
set -euo pipefail
umask 077
export QA_RUNTIME="${QA_RUNTIME:-$PWD/.runtime}" QA_PROJECT="${QA_PROJECT:-subkit-qa-resilience}" QA_BASE="http://127.0.0.1:${SUBKIT_HOST_PORT:-3000}"
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32) SUBKIT_DB_PASSWORD=$(openssl rand -hex 24) MASTER_KEY=$(openssl rand -hex 32)
# run.mjs starts the engine again with the same Compose project, so the opt-in is exported.
export SUBKIT_ALLOW_MOCK=1
mkdir -p "$QA_RUNTIME/evidence"; : "${SUBKIT_IMAGE:?resolved release image required}"
bash qa/release.sh docker-compose.yml
compose=(docker compose -p "$QA_PROJECT" -f "$QA_RUNTIME/docker-compose.yml")
cleanup(){ "${compose[@]}" logs --no-color engine 2>/dev/null | python3 qa/evidence.py events > "$QA_RUNTIME/evidence/engine.jsonl" || true; "${compose[@]}" down --volumes --remove-orphans >/dev/null || true; }
trap cleanup EXIT
"${compose[@]}" up -d --wait --wait-timeout 360
node qa/smoke.mjs bootstrap
export SUBKIT_API_KEY=$(cat "$QA_RUNTIME/key"); rm "$QA_RUNTIME/key"
node qa/resilience/run.mjs "${compose[*]}"