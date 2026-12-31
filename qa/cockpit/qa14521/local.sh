#!/usr/bin/env bash
# QA-14521 final-run safety journeys on one local-workspace Engine from the release pin (qa/lib/launcher.sh):
#   bash qa/cockpit/qa14521/local.sh <evidence directory> [reservation.json]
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
qa_launcher_begin "$root/qa/cockpit/qa14521" "$1" "$reservation"
export QA_ONLY
QA_ONLY=$(jq -r '.selectedCases // (.goals | keys) | join(" ")' "$reservation")
# An environment that cannot run the suite writes one blocked verdict per selected journey and exits 77.
blocked() {
  jq -n --arg ids "$QA_ONLY" --arg reason "$1" \
    '{status:"blocked",attempts:[($ids | split(" ")[]) | {id:.,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
  exit 77
}
# Shared with other suites: the QA-14473 database probe, the Engine-log check of QA-14475, the restart that keeps
# the Engine's environment and storage, the wire formats of the QA-14516 model server and the MCP client.
probe="$root/qa/mcp/qa14473/database-ready.mjs"
verify="$root/qa/cockpit/qa14475/verify.py"
restart="$root/qa/exploratory/cockpit-source-view-b/restart.sh"
shared=("$root"/qa/lib/final-run/*.mjs "$root/qa/cockpit/qa14516-web-watcher/"{author,provider}.mjs "$root/qa/cockpit/qa14516/cases.mjs"
  "$root/qa/exploratory/mcp-member-task/client.mjs" "$root/apps/engine/src/test-helpers/chat/slack-signature.ts" "$probe" "$verify" "$restart")
git diff --exit-code HEAD -- "${shared[@]}"
sha256sum "$QA_JOURNEY_DIR/cases.mjs" "${shared[@]}" >> "$QA_RESULTS/harness.sha256"
if [[ -z "${QA_EXTERNAL_DATABASE_URL:-}" ]] && ! { docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; }; then
  blocked 'PostgreSQL is unavailable: configure QA_EXTERNAL_DATABASE_URL or provide a working Docker Compose environment.'
fi
if [[ -n "${QA_EXTERNAL_DATABASE_URL:-}" ]]; then
  database_status=0
  bun "$probe" >/dev/null 2>&1 || database_status=$?
  if [[ $database_status == 77 ]]; then
    blocked 'PostgreSQL is unavailable: the configured external database did not complete a readiness query. Restore connectivity and database access, then retry.'
  elif [[ $database_status != 0 ]]; then
    echo 'PostgreSQL readiness check could not execute.' >&2
    exit "$database_status"
  fi
fi
# The Cockpit steps need a real Chromium.
qa_launcher_require_chromium
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
# Slack answers on loopback; the Engine learns the address at its start and the journey listens there.
export QA_SLACK_PORT QA_SLACK_SIGNING_SECRET
QA_SLACK_PORT=$(python3 -c "import socket; s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1])")
QA_SLACK_SIGNING_SECRET=$(openssl rand -hex 16)
# SubKit calls a model unchecked only in a local workspace, so the suite runs one (files on disk, no object store).
QA_ENGINE_SLACK_API_URL="http://127.0.0.1:$QA_SLACK_PORT/api/" QA_DEPLOYMENT_MODE=local_workspace qa_launcher_start_engine --allow-mock
if [[ " $QA_ONLY " == *' chat-first-18-write-never-executes-without-confirmation '* ]]; then
  # The Slack signing secret becomes active with the next start of the Engine.
  QA_PHASE=prepare node "$QA_JOURNEY_DIR/journey.mjs"
  source "$restart"
  qa_sources_restart_engine
fi
node "$QA_JOURNEY_DIR/journey.mjs"

python3 "$verify" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
if jq -e 'any(.attempts[]; .status == "blocked")' "$QA_RESULTS/result.json" >/dev/null; then
  exit 77
fi
