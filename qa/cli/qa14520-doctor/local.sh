#!/usr/bin/env bash
# QA-14520 doctor journey (a live Engine whose PostgreSQL is stopped) on a local-workspace Engine from the release pin
# (qa/lib/launcher.sh) with a PostgreSQL of its own (database.sh):
#   bash qa/cli/qa14520-doctor/local.sh <evidence directory> [reservation.json]
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
source "$root/qa/cli/qa14520-doctor/database.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
# Preserve prior evidence while ensuring this invocation cannot reuse a stale pass.
if [[ -f "$reservation" && -f "$1/result.json" ]]; then
  previous_receipt=$(mktemp "$1/result.previous.XXXXXX.json")
  mv -- "$1/result.json" "$previous_receipt"
fi
qa_launcher_begin "$root/qa/cli/qa14520-doctor" "$1" "$reservation"
export QA_ONLY
QA_ONLY=$(jq -r '.selectedCases // (.goals | keys) | join(" ")' "$reservation")
sha256sum "$QA_JOURNEY_DIR"/{cases.mjs,database.sh} "$root/qa/mcp/qa5/verify.py" >> "$QA_RESULTS/harness.sha256"

blocked() {
  jq -n --arg ids "$QA_ONLY" --arg reason "$1" \
    '{status:"blocked",attempts:[($ids | split(" ")[]) | {id:.,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
  exit 77
}
# The launcher's cleanup empties the database, so PostgreSQL has to run once more before its own files go.
doctor_cleanup() {
  local status=$?
  trap - EXIT
  if [[ -n "${QA_DOCTOR_PG_DIR:-}" ]] && ! "$QA_DOCTOR_PG_BIN/pg_ctl" -D "$QA_DOCTOR_PG_DIR/data" status >/dev/null 2>&1; then
    doctor_database_control start || true
  fi
  qa_launcher_cleanup || status=1
  if doctor_database_remove; then
    echo '{"owned_postgres_removed":true}' > "$QA_RESULTS/postgres-teardown.json"
  else
    echo '{"owned_postgres_removed":false}' > "$QA_RESULTS/postgres-teardown.json"
    status=1
  fi
  exit "$status"
}
trap doctor_cleanup EXIT

# The journey stops its database, so a configured shared one (QA_EXTERNAL_DATABASE_URL) is never used.
unset QA_EXTERNAL_DATABASE_URL
mode=$(doctor_database_mode)
[[ -n "$mode" ]] || blocked 'PostgreSQL is unavailable: this journey stops its own database and needs a working Docker Compose environment or installed PostgreSQL server binaries (QA_POSTGRES_BIN).'
# A fixed port: the restarted database has to come back at the address in DATABASE_URL.
SUBKIT_DB_PORT=$(doctor_free_port)
if [[ $mode == server ]]; then
  doctor_database_create || blocked 'PostgreSQL is unavailable: the installed server binaries could not start a database for this journey.'
  export QA_EXTERNAL_DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/postgres?sslmode=disable"
fi
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
qa_launcher_start_engine --allow-mock
qa_launcher_prepare_cli
export QA_ENGINE_PID QA_LAUNCHER_PROJECT
node "$QA_JOURNEY_DIR/journey.mjs"

python3 "$root/qa/mcp/qa5/verify.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
if jq -e 'any(.attempts[]; .status == "blocked")' "$QA_RESULTS/result.json" >/dev/null; then
  exit 77
fi
