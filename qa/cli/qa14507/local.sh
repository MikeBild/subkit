#!/usr/bin/env bash
# QA-14507 cli journeys (a personal default selects the unfiltered intake list, a move keeps the original item) in
# two separate workspaces: a server-mode Engine from the release pin (qa/lib/launcher.sh) and, as the comparison
# workspace, a second Engine of the same signed binary on a sibling database (comparison-database.mjs):
#   bash qa/cli/qa14507/local.sh <evidence directory> [reservation.json]
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"

# The comparison workspace: the same signed Engine binary as a second process on a sibling database. A server that
# refuses a second database blocks both journeys (QA_COMPARISON_UNAVAILABLE): their starting state has two workspaces.
qa14507_start_comparison() {
  mkdir -p "$QA_RESULTS/comparison" "$QA_RUNTIME/comparison"/{home,state,config}
  local url port
  if ! url=$(bun "$QA_JOURNEY_DIR/comparison-database.mjs" create "$QA_RESULTS/comparison/database-before.json" 2>"$QA_RUNTIME/comparison/database.err"); then
    export QA_COMPARISON_UNAVAILABLE='A second isolated workspace is unavailable: the PostgreSQL server refused a second database for the comparison Engine. Grant CREATE DATABASE to the journey role, then retry.'
    return 0
  fi
  QA14507_COMPARISON_DATABASE=created
  port=$(python3 -c "import socket; s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1])")
  export QA_COMPARISON_BASE="http://127.0.0.1:$port" QA_COMPARISON_BOOTSTRAP_KEY
  QA_COMPARISON_BOOTSTRAP_KEY=$(openssl rand -hex 32)
  mkfifo -m 600 "$QA_RUNTIME/comparison/launcher.stdin"
  exec 8<>"$QA_RUNTIME/comparison/launcher.stdin"
  (
    cd "$QA_RUNTIME/comparison"
    exec env -i PATH="$PATH" HOME="$QA_RUNTIME/comparison/home" CONFIGURATION_DIRECTORY="$QA_RUNTIME/comparison/config" STATE_DIRECTORY="$QA_RUNTIME/comparison/state" \
      NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" SUBKIT_DEPLOYMENT_MODE=server SUBKIT_LOCAL_PORT="$port" \
      DATABASE_URL="$url" MASTER_KEY="$(openssl rand -hex 32)" SUBKIT_BOOTSTRAP_KEY="$QA_COMPARISON_BOOTSTRAP_KEY" \
      "${QA_OBJECT_STORAGE_ENV[@]}" LLM_PROVIDER=mock SUBKIT_ALLOW_MOCK=1 "$QA_RUNTIME/engine_linux_x64"
  ) <"$QA_RUNTIME/comparison/launcher.stdin" 8>&- > "$QA_RUNTIME/comparison/engine.raw" 2>&1 &
  QA_FIXTURE_PID=$!
  printf '{"launch_secret":"%s"}\n' "$(openssl rand -hex 32)" >&8
  qa_launcher_wait_ready "$QA_COMPARISON_BASE" "$QA_FIXTURE_PID"
}

# Stops the comparison Engine and drops its database before the shared launcher teardown.
qa14507_cleanup() {
  if [[ -n "${QA_FIXTURE_PID:-}" ]]; then
    kill "$QA_FIXTURE_PID" 2>/dev/null || true
    wait "$QA_FIXTURE_PID" 2>/dev/null || true
  fi
  if [[ -n "${QA14507_COMPARISON_DATABASE:-}" ]]; then
    bun "$QA_JOURNEY_DIR/comparison-database.mjs" drop "$QA_RESULTS/comparison/teardown.json" || echo '{"database":"comparison sibling","action":"drop","remaining":1}' > "$QA_RESULTS/comparison/teardown.json"
  fi
  qa_launcher_cleanup
}
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
# Preserve prior evidence while ensuring this invocation cannot reuse a stale pass.
if [[ -f "$reservation" && -f "$1/result.json" ]]; then
  previous_receipt=$(mktemp "$1/result.previous.XXXXXX.json")
  mv -- "$1/result.json" "$previous_receipt"
fi
qa_launcher_begin "$root/qa/cli/qa14507" "$1" "$reservation"
trap qa14507_cleanup EXIT
export QA_ONLY
QA_ONLY=$(jq -r '.selectedCases // (.goals | keys) | join(" ")' "$reservation")
# The readiness probes are the QA-14473 ones: same external services, same blocked receipts.
probes="$root/qa/mcp/qa14473"
sha256sum "$QA_JOURNEY_DIR/cases.mjs" "$QA_JOURNEY_DIR/comparison-database.mjs" "$probes/storage-ready.mjs" "$probes/database-ready.mjs" "$root/qa/mcp/qa5/verify.py" >> "$QA_RESULTS/harness.sha256"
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
qa14507_start_comparison
node "$QA_JOURNEY_DIR/journey.mjs"

python3 "$root/qa/mcp/qa5/verify.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
if [[ -f "$QA_RESULTS/comparison/attempt.json" ]]; then
  # The comparison Engine's log must explain every request made to it too; anything else downgrades the
  # journeys (and the run) the way verify.py does for the primary Engine.
  python3 "$root/qa/lib/verify-log.py" "$QA_RUNTIME/comparison/engine.raw" "$QA_RESULTS/comparison" > /dev/null
  comparison_status=$(jq -r .status "$QA_RESULTS/comparison/result.json")
  if [[ $comparison_status != passed ]]; then
    jq --arg status "$comparison_status" '
      .attempts |= map(if .status == "passed" then .status = $status else . end)
      | if .status == "passed" then .status = $status else . end' "$QA_RESULTS/result.json" > "$QA_RESULTS/result.next.json"
    mv "$QA_RESULTS/result.next.json" "$QA_RESULTS/result.json"
  fi
fi
if jq -e 'any(.attempts[]; .status == "blocked")' "$QA_RESULTS/result.json" >/dev/null; then
  exit 77
fi
