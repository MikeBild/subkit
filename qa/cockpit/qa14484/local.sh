#!/usr/bin/env bash
# QA-14484 cockpit journeys on one server-mode Engine from the release pin (qa/lib/launcher.sh):
#   bash qa/cockpit/qa14484/local.sh <evidence directory> [reservation.json]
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
qa_launcher_begin "$root/qa/cockpit/qa14484" "$1" "$reservation"
export QA_ONLY
QA_ONLY=$(jq -r '.selectedCases // (.goals | keys) | join(" ")' "$reservation")
# An environment that cannot run the suite writes one blocked verdict per selected journey and exits 77.
blocked() {
  jq -n --arg ids "$QA_ONLY" --arg reason "$1" \
    '{status:"blocked",attempts:[($ids | split(" ")[]) | {id:.,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
  exit 77
}
# The readiness probes are the QA-14473 ones: same external services, same blocked receipts.
probes="$root/qa/mcp/qa14473"
# The Engine-log check is the QA-14475 one: claimed calls and executions, Cockpit and CLI traffic counted.
verify="$root/qa/cockpit/qa14475/verify.py"
sha256sum "$QA_JOURNEY_DIR/cases.mjs" "$QA_JOURNEY_DIR/ledger.mjs" "$verify" "$probes/storage-ready.mjs" "$probes/database-ready.mjs" >> "$QA_RESULTS/harness.sha256"
compose_available() { docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; }
if [[ -z "${QA_EXTERNAL_DATABASE_URL:-}" ]] && ! compose_available; then
  blocked 'PostgreSQL is unavailable: configure QA_EXTERNAL_DATABASE_URL or provide a working Docker Compose environment.'
fi
if [[ -n "${QA_EXTERNAL_DATABASE_URL:-}" ]]; then
  database_status=0
  bun "$probes/database-ready.mjs" >/dev/null 2>&1 || database_status=$?
  if [[ $database_status == 77 ]]; then
    blocked 'PostgreSQL is unavailable: the configured external database did not complete a readiness query. Restore connectivity and database access, then retry.'
  elif [[ $database_status != 0 ]]; then
    echo 'PostgreSQL readiness check could not execute.' >&2
    exit "$database_status"
  fi
fi
if [[ -n "${QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT:-}" ]]; then
  for binding in QA_EXTERNAL_OBJECT_STORAGE_BUCKET QA_EXTERNAL_OBJECT_STORAGE_ACCESS_KEY_ID QA_EXTERNAL_OBJECT_STORAGE_SECRET_ACCESS_KEY; do
    [[ -n "${!binding:-}" ]] || blocked "Object storage is unavailable: configure $binding for the external S3-compatible store."
  done
  bun "$probes/storage-ready.mjs" || blocked 'Object storage is unavailable: the configured external bucket could not be read. Restore service connectivity and bucket access, then retry.'
elif ! compose_available; then
  blocked 'Object storage is unavailable: configure QA_EXTERNAL_OBJECT_STORAGE_ENDPOINT and its bucket/credentials or provide a working Docker Compose environment.'
fi
# The Cockpit steps need a real Chromium.
if ! node -e 'const {chromium}=require("playwright");const p=process.env.QA_CHROMIUM_EXECUTABLE||chromium.executablePath();require("fs").accessSync(p,require("fs").constants.X_OK)' >/dev/null 2>&1; then
  blocked 'Chromium is unavailable: install the Playwright Chromium or set QA_CHROMIUM_EXECUTABLE.'
fi
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
# The two app-deployment journeys read the apps and restore the workflow with the signed CLI.
if [[ " $QA_ONLY " == *" app-operator-"* ]]; then
  qa_launcher_prepare_cli
fi
QA_DEPLOYMENT_MODE=server qa_launcher_start_engine --allow-mock --mock-provider
node "$QA_JOURNEY_DIR/journey.mjs"

python3 "$verify" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
if jq -e 'any(.attempts[]; .status == "blocked")' "$QA_RESULTS/result.json" >/dev/null; then
  exit 77
fi
