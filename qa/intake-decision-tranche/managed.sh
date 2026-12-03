#!/usr/bin/env bash
set -euo pipefail
export QA_INTAKE_MODE=recurring
unset QA_INTAKE_CASES
result=0
bash qa/task-budget/run.sh "$1" intake-tranche || result=$?
if [[ -s "$1/observations.json" ]]; then
  python3 qa/cloud/operational_receipt.py intake-decision-tranche "$1/observations.json" "$QA_RELEASE_TAG" >"$1/spec-results.json"
fi
exit "$result"
