#!/usr/bin/env bash
# QA-14508 notification channel journey over HTTP (a destination targeted by a rule is protected) on a local-workspace
# Engine from the release pin (qa/lib/launcher.sh), with two invited members:
#   bash qa/http-notifications/qa14508/local.sh <evidence directory> [reservation.json]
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
qa_launcher_begin "$root/qa/http-notifications/qa14508" "$1" "$reservation"
export QA_ONLY
QA_ONLY=$(jq -r '.selectedCases // (.goals | keys) | join(" ")' "$reservation")
# The database readiness probe is the QA-14473 one: same external service, same blocked receipt.
probes="$root/qa/mcp/qa14473"
sha256sum "$QA_JOURNEY_DIR/cases.mjs" "$probes/database-ready.mjs" "$root/qa/mcp/qa5/verify.py" >> "$QA_RESULTS/harness.sha256"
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
# A local workspace keeps its objects on the filesystem: no object storage is needed.
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
qa_launcher_start_engine --allow-mock
node "$QA_JOURNEY_DIR/journey.mjs"

python3 "$root/qa/mcp/qa5/verify.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
if jq -e 'any(.attempts[]; .status == "blocked")' "$QA_RESULTS/result.json" >/dev/null; then
  exit 77
fi
