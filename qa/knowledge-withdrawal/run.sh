#!/usr/bin/env bash
set -euo pipefail
umask 077
export QA_RUNTIME="${QA_RUNTIME:-$PWD/.runtime}"
export QA_PROJECT="${QA_PROJECT:-subkit-knowledge-withdrawal}"
export QA_BASE="http://127.0.0.1:${SUBKIT_HOST_PORT:-3000}"
export SUBKIT_BOOTSTRAP_KEY="$(openssl rand -hex 32)" SUBKIT_DB_PASSWORD="$(openssl rand -hex 24)" MASTER_KEY="$(openssl rand -hex 32)"
: "${SUBKIT_IMAGE:?resolved release image required}"
mkdir -p "$QA_RUNTIME/evidence"
bash qa/release.sh docker-compose.yml
compose=(docker compose -p "$QA_PROJECT" -f "$QA_RUNTIME/docker-compose.yml" -f qa/knowledge-withdrawal/compose.local.yml)
source qa/provider-suites/compose-teardown.sh
cleanup(){
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events >"$QA_RUNTIME/evidence/engine.jsonl" || true
  qa_provider_compose_teardown "$QA_PROJECT" "$QA_RUNTIME/evidence/provider-teardown.json" "${compose[@]}"
  if [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true ]]; then
    printf '{"compose_down_exit":%s,"remaining_project_resources":%s}\n' "$QA_PROVIDER_TEARDOWN_EXIT" "$QA_PROVIDER_REMAINING_RESOURCES" >"$QA_RUNTIME/evidence/teardown.json"
  else
    printf '{"compose_down_exit":%s,"remaining_project_resources":null}\n' "$QA_PROVIDER_TEARDOWN_EXIT" >"$QA_RUNTIME/evidence/teardown.json"
  fi
}
trap cleanup EXIT
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 360
node qa/smoke.mjs bootstrap
export SUBKIT_API_KEY="$(<"$QA_RUNTIME/key")"; rm "$QA_RUNTIME/key"
node qa/knowledge-withdrawal/journey.mjs
