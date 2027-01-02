#!/usr/bin/env bash
# UI-29 cli journeys (graceful stop, files across a restart, missing storage parent, superseded settings candidate) on a
# local-workspace Engine from the release pin (qa/lib/launcher.sh) that the journeys stop and start (engine.sh):
#   bash qa/cli/ui29/local.sh <evidence directory> [reservation.json]
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
source "$root/qa/cli/ui29/engine.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
# Preserve prior evidence while ensuring this invocation cannot reuse a stale pass.
if [[ -f "$reservation" && -f "$1/result.json" ]]; then
  previous_receipt=$(mktemp "$1/result.previous.XXXXXX.json")
  mv -- "$1/result.json" "$previous_receipt"
fi
qa_launcher_begin "$root/qa/cli/ui29" "$1" "$reservation"
export QA_ONLY
QA_ONLY=$(jq -r '.selectedCases // (.goals | keys) | join(" ")' "$reservation")
# An environment that cannot run the suite writes one blocked verdict per selected journey and exits 77.
blocked() {
  jq -n --arg ids "$QA_ONLY" --arg reason "$1" \
    '{status:"blocked",attempts:[($ids | split(" ")[]) | {id:.,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
  exit 77
}
# The readiness probe is the QA-14473 one: same external database, same blocked receipt.
probe="$root/qa/mcp/qa14473/database-ready.mjs"
verify="$root/qa/mcp/qa5/verify.py"
sha256sum "$QA_JOURNEY_DIR"/{cases.mjs,engine.sh} "$probe" "$verify" >> "$QA_RESULTS/harness.sha256"
if [[ -n "${QA_EXTERNAL_DATABASE_URL:-}" ]]; then
  database_status=0
  bun "$probe" >/dev/null 2>&1 || database_status=$?
  if [[ $database_status == 77 ]]; then
    blocked 'PostgreSQL is unavailable: the configured external database did not complete a readiness query. Restore connectivity and database access, then retry.'
  elif [[ $database_status != 0 ]]; then
    echo 'PostgreSQL readiness check could not execute.' >&2
    exit "$database_status"
  fi
elif ! (docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1); then
  blocked 'PostgreSQL is unavailable: configure QA_EXTERNAL_DATABASE_URL or provide a working Docker Compose environment.'
fi
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
QA_DEPLOYMENT_MODE=local_workspace qa_launcher_start_engine --allow-mock
qa_launcher_prepare_cli
ui29_engine_remember
ui29_serve_engine node "$QA_JOURNEY_DIR/journey.mjs"

python3 "$verify" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
if jq -e 'any(.attempts[]; .status == "blocked")' "$QA_RESULTS/result.json" >/dev/null; then
  exit 77
fi
