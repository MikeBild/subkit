#!/usr/bin/env bash
set -euo pipefail
umask 077
export QA_RUNTIME=${QA_RUNTIME:-"$PWD/.runtime/personas"}
[[ $# == 0 || ( $# == 1 && "$1" == "$QA_RUNTIME/evidence" ) ]]
export QA_PROJECT=${QA_PROJECT:-subkit-personas}
export QA_BASE="http://127.0.0.1:${SUBKIT_HOST_PORT:-3000}"
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
export QA_FIXTURE_PATH="$PWD/qa/personas"
export QA_FIXTURE_BASE="http://127.0.0.1:${QA_FIXTURE_PORT:-18081}"
mkdir -p "$QA_RUNTIME/home"
node qa/personas/results.mjs prepare

stage=release
cleanup() {
  local rc=$?
  printf '{"schema_version":1,"release":"%s","stage":"%s","exit_code":%d}\n' \
    "$QA_RELEASE_TAG" "$stage" "$rc" > "$QA_RUNTIME/evidence/runner.json"
  rm -f "$QA_RUNTIME/key"
  if [[ -f "$QA_RUNTIME/docker-compose.yml" ]]; then
    "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$QA_RUNTIME/evidence/containers.jsonl" || true
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events > "$QA_RUNTIME/evidence/engine.jsonl" || true
    source qa/provider-suites/compose-teardown.sh
    qa_provider_compose_teardown "$QA_PROJECT" "$QA_RUNTIME/evidence/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || exit 1
  fi
}
compose=(docker compose -p "$QA_PROJECT" -f "$QA_RUNTIME/docker-compose.yml" -f "$QA_FIXTURE_PATH/compose.yml")
trap cleanup EXIT
: "${SUBKIT_IMAGE:?resolved release image required}"
bash qa/release.sh docker-compose.yml
bash qa/release.sh subkit-linux-x64
chmod +x "$QA_RUNTIME/subkit-linux-x64"
printf '%s\n' "$QA_RELEASE" >"$QA_RUNTIME/evidence/release.json"
stage=compose
"${compose[@]}" up --detach --wait --wait-timeout 360
stage=bootstrap
node qa/smoke.mjs bootstrap cockpit --without-model
export SUBKIT_API_KEY=$(cat "$QA_RUNTIME/key")
rm "$QA_RUNTIME/key"
stage=journeys
node qa/personas/journeys.mjs
