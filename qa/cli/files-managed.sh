#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}" "${QA_PROJECT:?}" "${QA_RELEASE:?}" "${SUBKIT_IMAGE:?}"
[[ "$1" == "$QA_RUNTIME/evidence" ]]
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
export QA_COMPOSE_OVERRIDE=qa/exploratory/notifications/compose.yml
mkdir -p "$1"
cleanup() {
  if [[ ! -f "$QA_RUNTIME/docker-compose.yml" ]]; then return; fi
  source qa/provider-suites/compose-teardown.sh
  qa_provider_compose_teardown "$QA_PROJECT" "$1/teardown.json" docker compose -p "$QA_PROJECT"     -f "$QA_RUNTIME/docker-compose.yml" -f "$QA_COMPOSE_OVERRIDE"
  [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || exit 1
}
trap 'cleanup "$1"' EXIT
result=0
python3 qa/cli/files-lifecycle.py || result=$?
if [[ -s "$1/spec-results.json" ]]; then
  mv "$1/spec-results.json" "$1/native-assertions.json"
  printf '%s\n' "$QA_RELEASE" >"$1/release.json"
  python3 qa/cloud/operational_receipt.py cli-files-lifecycle "$1/native-assertions.json" "$QA_RELEASE_TAG" >"$1/spec-results.json"
  exit 0
fi
exit "$result"
