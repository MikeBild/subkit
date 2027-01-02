#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../lib/launcher-stage.sh"
suite=$1
output=$2
status=0
# A suite that stops early names its step and error in the receipt (qa/cloud/stopped.py).
stderr_log=$(mktemp)
trap 'rm -f "$stderr_log"' EXIT
export QA_STOP_FILE="$output/journey-stop.json"
export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import=$PWD/qa/cloud/journey-stop.mjs"
run_suite() {
case "$suite" in
  personas)
    bash qa/personas/run.sh "$output" || status=$?
    if [[ -s "$output/spec-results.json" ]]; then
      mv "$output/spec-results.json" "$output/personas-observations.json"
    fi
    ;;
  engine-settings-persistence|cli-profile-workspaces) bash qa/cloud/operator-managed.sh "$suite" "$output" || status=$? ;;
  task-personas-handoff) bash qa/task-personas/run.sh "$output" convert-exact-run continue-workflow held-permit held-decline || status=$? ;;
  held-airtable-graph) QA_AIRTABLE_SCENARIO=changed-record-boundary bash qa/airtable/run.sh "$output" || status=$? ;;
  cockpit-reconnect) bash qa/exploratory/confidential-failure-recovery/run.sh "$output" || status=$? ;;
  connector-maintenance) bash qa/exploratory/connectors/run.sh || status=$? ;;
  connector-oauth) bash qa/exploratory/installed-cockpit-positive/run.sh "$output" "$PWD/qa/exploratory/connector-oauth/journey.mjs" || status=$? ;;
  intake-original) bash qa/exploratory/intake-attachments/run.sh "$output" || status=$? ;;
  intercom-returning) bash qa/intercom/run.sh "$output" || status=$? ;;
  reusable-orders) bash qa/exploratory/reusable-orders/run.sh "$output" || status=$? ;;
  postgres-operations)
    QA_PG_OPERATIONS_ONLY=1 QA_HISTORY_ENGINE_TZ=UTC bash qa/exploratory/cockpit-file-history/run.sh "$output" postgres || status=$?
    ;;
  postgres-recipes)
    QA_HISTORY_ENGINE_TZ=UTC bash qa/exploratory/cockpit-file-history/run.sh "$output" postgres || status=$?
    ;;
  square-recipes|shopify-recipes|monday-recipes)
    provider=${suite%-recipes}
    bash qa/exploratory/cockpit-file-history/run.sh "$output" "$provider" || status=$?
    ;;
  operator-remediation) bash qa/exploratory/cockpit-file-history/run.sh "$output" "$suite" || status=$? ;;
  first-use-approver)
    bash qa/exploratory/installed-cockpit-positive/run.sh "$output" "$PWD/qa/exploratory/first-use-approver-binding/journey.mjs" || status=$?
    ;;
  asana-recipes)
    bash qa/exploratory/installed-cockpit-positive/run.sh "$output" "$PWD/qa/exploratory/recipes-asana/journey.mjs" || status=$?
    ;;
  s3-recipes) bash qa/exploratory/recipes-s3/run.sh "$output" || status=$? ;;
  finance-usage-utc) bash qa/finance/run.sh "$output" || status=$? ;;
  scheduler-calendar) bash qa/schedule-calendar/run.sh "$output" || status=$? ;;
  schedule-dispatch-isolation)
    bash qa/exploratory/installed-cockpit-positive/run.sh "$output" "$PWD/qa/exploratory/schedule-dispatch-isolation/journey.mjs" || status=$?
    ;;
  vault-business)
    QA_VAULT_BUSINESS_NO_ENGINE_LOG=1 bash qa/exploratory/vault-business/run.sh "$output" || status=$?
    ;;
  file-data-management)
    QA_FILE_BATCH=all bash qa/exploratory/installed-cockpit-positive/run.sh "$output" "$PWD/qa/exploratory/file-data-management/journey.mjs" || status=$?
    ;;
  knowledge-reactivation)
    bash qa/exploratory/cockpit-file-history/run.sh "$output" knowledge-reactivation || status=$?
    ;;
  approval-expiry-notice) QA_EXPIRY_NOTICE_ONLY=1 QA_FIRST_PARTY_DIAGNOSTICS=1 bash qa/task-budget/run.sh "$output" approval-expiry || status=$? ;;
  notification-cli) bash qa/exploratory/notifications/run.sh "$output" || status=$? ;;
  ticket-recipes) QA_RECURRING_TICKET_CASES=1 bash qa/exploratory/recipes-tickets/run.sh "$output" || status=$? ;;
  linear-recipes) bash qa/exploratory/recipes-linear/run.sh "$output" || status=$? ;;
  chat-consent|caller-budget|installed-cockpit-positive) bash "qa/exploratory/$suite/run.sh" "$output" || status=$? ;;
  skill-candidate-bulk) QA_SKILL_BULK=1 bash qa/exploratory/skill-candidate-decisions/run.sh "$output" || status=$? ;;
  hubspot-recipes) bash qa/exploratory/recipes-hubspot/run.sh "$output" || status=$? ;;
  branding|monthly-spend) bash "qa/exploratory/$suite/run.sh" "$output" || status=$? ;;
  *) QA_FIRST_PARTY_DIAGNOSTICS=1 bash qa/task-budget/run.sh "$output" "$suite" || status=$? ;;
esac
}
qa_capture_stderr "$stderr_log"
run_suite
qa_release_stderr
unset NODE_OPTIONS
if [[ ! -s "$output/release.json" && -d "$output" ]]; then
  # The launcher stopped before it copied the release identity; the receipt still names why.
  cp "$stderr_log" "$output/launcher-stderr.txt"
  python3 qa/cloud/first_party.py --stopped "$suite" "$output" "$QA_RELEASE_TAG" "$status" >"$output/spec-results.tmp" &&
    mv "$output/spec-results.tmp" "$output/spec-results.json"
  rm -f "$output/spec-results.tmp" "$output/launcher-stderr.txt"
fi
if [[ -s "$output/release.json" ]]; then
  cp "$stderr_log" "$output/launcher-stderr.txt"
  if ! python3 qa/cloud/first_party.py "$suite" "$output" "$QA_RELEASE_TAG" >"$output/spec-results.tmp"; then
    rm -f "$output/spec-results.tmp" "$output/launcher-stderr.txt"
    exit 1
  fi
  rm -f "$output/launcher-stderr.txt"
  mv "$output/spec-results.tmp" "$output/spec-results.json"
  # A launcher that failed before producing a verdict still has a technical failure.
  if [[ "$status" != 0 ]] && jq -e 'all(.cases[]; .status == "inconclusive")' "$output/spec-results.json" >/dev/null; then
    exit "$status"
  fi
  # The managed runner evaluates the observed product verdict alongside cleanup.
  exit 0
fi
exit "$status"
