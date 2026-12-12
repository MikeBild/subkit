#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
export QA_BUDGET_CASE=${1:?case required}
export QA_OPERATOR_OUTPUT=${2:?evidence directory required}
QA_OPERATOR_OUTPUT=$(realpath "$QA_OPERATOR_OUTPUT")
export QA_BUDGET_IDS
QA_BUDGET_IDS=$(python3 - "$root/qa/journeys/catalog.json" "$QA_BUDGET_CASE" <<'PY'
import json,sys
print(json.dumps(json.load(open(sys.argv[1]))['suites']['http-budget-'+sys.argv[2]]['cases']))
PY
)
preflight=0
node "$root/qa/http-budget/journey.mjs" --preflight || preflight=$?
if [[ "$preflight" -ne 0 && "$preflight" -ne 77 ]]; then exit "$preflight"; fi
if [[ -f "$QA_OPERATOR_OUTPUT/spec-results.json" ]]; then
  printf '%s\n' '{"database_started":false}' > "$QA_OPERATOR_OUTPUT/teardown.json"
  exit "$preflight"
fi
prerequisite=0
reason=$(bun "$root/qa/http-budget/prerequisites.ts") || prerequisite=$?
if [[ "$prerequisite" -ne 0 ]]; then
  QA_BUDGET_BLOCK_REASON="$reason" node "$root/qa/http-budget/journey.mjs" --blocked
  printf '%s\n' '{"database_started":false}' > "$QA_OPERATOR_OUTPUT/teardown.json"
  exit 77
fi
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
jq -n --arg commit "$QA_PIN_COMMIT" '{release:{commit:$commit}}' > "$QA_OPERATOR_OUTPUT/reservation.json"
qa_launcher_begin "$root/qa/http-budget" "$QA_OPERATOR_OUTPUT" "$QA_OPERATOR_OUTPUT/reservation.json"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
QA_DEPLOYMENT_MODE=server qa_launcher_start_engine --resolved-cache --mock-provider
printf '%s' "$QA_BOOTSTRAP_KEY" > "$QA_RUNTIME/bootstrap-token"
ln -s "$QA_RUNTIME/engine.raw" "$QA_RUNTIME/engine.private.log"
cd "$QA_RUNTIME"
node "$root/qa/http-budget/journey.mjs"
