#!/usr/bin/env bash
# QA-14512 cli journeys (a Google Chat retry with one request ID keeps one message, a strict Google Chat reply to a missing thread fails without a new thread, deleting one outbound subscription keeps its sibling, an overlapping signing-key rotation) on a server-mode Engine from the release pin (qa/lib/launcher.sh):
#   bash qa/cli/qa14512/local.sh <evidence directory> [reservation.json]
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
# Preserve prior evidence while ensuring this invocation cannot reuse a stale pass.
if [[ -f "$reservation" && -f "$1/result.json" ]]; then
  previous_receipt=$(mktemp "$1/result.previous.XXXXXX.json")
  mv -- "$1/result.json" "$previous_receipt"
fi
qa_launcher_begin "$root/qa/cli/qa14512" "$1" "$reservation"
export QA_ONLY
QA_ONLY=$(jq -r '.selectedCases // (.goals | keys) | join(" ")' "$reservation")
# The readiness probes are the QA-14473 ones: same external services, same blocked receipts.
probes="$root/qa/mcp/qa14473"
sha256sum "$QA_JOURNEY_DIR/cases.mjs" "$probes/storage-ready.mjs" "$probes/database-ready.mjs" "$root/qa/mcp/qa5/verify.py" >> "$QA_RESULTS/harness.sha256"
# A missing database is an environment block, before any subject is copied or started.
if [[ -z "${QA_EXTERNAL_DATABASE_URL:-}" ]] && ! (docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1); then
  jq -n --arg ids "$QA_ONLY" \
    --arg reason 'PostgreSQL is unavailable: configure QA_EXTERNAL_DATABASE_URL or provide a working Docker Compose environment.' \
    '{status:"blocked",attempts:[($ids | split(" ")[]) | {id:.,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
  exit 77
fi
# Only a readiness failure blocks; unrelated helper/startup errors remain failures.
if [[ -n "${QA_EXTERNAL_DATABASE_URL:-}" ]]; then
  database_status=0
  bun "$probes/database-ready.mjs" >/dev/null 2>&1 || database_status=$?
  if [[ $database_status == 77 ]]; then
    jq -n --arg ids "$QA_ONLY" \
      --arg reason 'PostgreSQL is unavailable: the configured external database did not complete a readiness query. Restore connectivity and database access, then retry.' \
      '{status:"blocked",attempts:[($ids | split(" ")[]) | {id:.,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
    exit 77
  elif [[ $database_status != 0 ]]; then
    echo 'PostgreSQL readiness check could not execute.' >&2
    exit "$database_status"
  fi
fi
# Match the launcher's storage selection: an explicit endpoint uses external S3;
# without one, storage requires Compose. Region is optional.
storage_reason=
if [[ -n "${QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT:-}" ]]; then
  missing_storage=()
  for binding in QA_EXTERNAL_OBJECT_STORAGE_BUCKET QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY; do
    [[ -n "${!binding:-}" ]] || missing_storage+=("$binding")
  done
  if (( ${#missing_storage[@]} )); then
    storage_reason="Object storage is unavailable: configure ${missing_storage[*]} for the external S3-compatible store."
  fi
elif ! (docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1); then
  storage_reason='Object storage is unavailable: configure QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT and its bucket/credentials or provide a working Docker Compose environment.'
fi
if [[ -z "$storage_reason" && -n "${QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT:-}" ]] && ! bun "$probes/storage-ready.mjs"; then
  storage_reason='Object storage is unavailable: the configured external bucket could not be read. Restore service connectivity and bucket access, then retry.'
fi
if [[ -n "$storage_reason" ]]; then
  jq -n --arg ids "$QA_ONLY" --arg reason "$storage_reason" \
    '{status:"blocked",attempts:[($ids | split(" ")[]) | {id:.,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
  exit 77
fi
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
QA_DEPLOYMENT_MODE=server qa_launcher_start_engine --allow-mock --mock-provider
qa_launcher_prepare_cli
node "$QA_JOURNEY_DIR/journey.mjs"

python3 "$root/qa/mcp/qa5/verify.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
if jq -e 'any(.attempts[]; .status == "blocked")' "$QA_RESULTS/result.json" >/dev/null; then
  exit 77
fi
