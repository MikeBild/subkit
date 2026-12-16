#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
managed=false
if [[ $# == 1 ]]; then
  [[ -n ${QA_RUNTIME:-} && "$1" == "$QA_RUNTIME/evidence" ]]
  managed=true
else
  [[ $# == 0 ]]
  : "${QA_RUN_PARENT:?Set a scratch parent for the isolated run}"
  mkdir -p "$QA_RUN_PARENT"
  export QA_RUNTIME
  QA_RUNTIME=$(mktemp -d "$QA_RUN_PARENT/cli-support.XXXXXXXX")
fi
suffix=${QA_RUNTIME##*.}
date -u +%FT%TZ > "$QA_RUNTIME/start"
export GITHUB_OUTPUT="$QA_RUNTIME/release-output"
export QA_RELEASE_TAG=${QA_RELEASE_TAG:-$QA_PIN_TAG}
if [[ -z ${QA_RELEASE:-} ]]; then
  python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
  export QA_RELEASE
  QA_RELEASE=$(sed -n 's/^release=//p' "$GITHUB_OUTPUT")
fi
[[ $(jq -er .tag <<< "$QA_RELEASE") == "$QA_RELEASE_TAG" ]]
printf '%s\n' "$QA_RELEASE" > "$QA_RUNTIME/release.json"
python3 qa/release.py download docker-compose.yml
python3 qa/release.py download subkit-linux-x64
chmod +x "$QA_RUNTIME/subkit-linux-x64"
export SUBKIT_IMAGE SUBKIT_DB_PASSWORD MASTER_KEY SUBKIT_BOOTSTRAP_KEY
SUBKIT_IMAGE=$(jq -r .engine_image "$QA_RUNTIME/release.json")
SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
MASTER_KEY=$(openssl rand -hex 32)
SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_HOST_PORT=${SUBKIT_HOST_PORT:-39075} SUBKIT_DB_PORT=${SUBKIT_DB_PORT:-35475}
export BIND_ADDRESS=127.0.0.1
export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT"
project=${QA_PROJECT:-subkit-support-${suffix,,}}
compose=(docker compose -p "$project" -f "$QA_RUNTIME/docker-compose.yml" -f qa/exploratory/notifications/compose.yml -f qa/exploratory/cli-support/compose.yml)
mkdir -p "$QA_RUNTIME/evidence"
cleanup() {
  rm -f "$QA_RUNTIME/key"
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
    python3 qa/evidence.py events >"$QA_RUNTIME/evidence/engine-events.jsonl" || true
  source qa/provider-suites/compose-teardown.sh
  qa_provider_compose_teardown "$project" "$QA_RUNTIME/evidence/teardown.json" "${compose[@]}"
  [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || exit 1
  date -u +%FT%TZ > "$QA_RUNTIME/end"
}
trap cleanup EXIT
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180
actual=$(docker inspect "$("${compose[@]}" ps -q engine)" --format '{{.Image}}')
test "$actual" = "$(jq -r .engine_config_digest "$QA_RUNTIME/release.json")"
printf '%s\n' "$actual" > "$QA_RUNTIME/evidence/observed-engine-config-digest"
node qa/smoke.mjs bootstrap cockpit
export SUBKIT_API_KEY
SUBKIT_API_KEY=$(<"$QA_RUNTIME/key")
rm "$QA_RUNTIME/key"
result=0
python3 qa/exploratory/cli-support/journey.py || result=$?
if [[ "$managed" == true && -s "$QA_RUNTIME/evidence/support-cases.json" ]]; then
  cp "$QA_RUNTIME/release.json" "$QA_RUNTIME/evidence/release.json"
  python3 qa/cloud/operational_receipt.py cli-support "$QA_RUNTIME/evidence/support-cases.json" "$QA_RELEASE_TAG"     >"$QA_RUNTIME/evidence/spec-results.json"
  # A failed product assertion is represented in the managed case receipt.
  if [[ "$result" == 1 ]]; then exit 0; fi
fi
exit "$result"
