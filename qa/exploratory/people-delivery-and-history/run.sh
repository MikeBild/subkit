#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
output=$(realpath -m "${1:?Provide an empty report directory}")
suite=qa/exploratory/people-delivery-and-history
launcher=qa/exploratory/installed-cockpit-positive/run.sh
sources=("$suite/run.sh" "$suite/journey.mjs" "$suite/check-engine.py" "$launcher"
  qa/release.py qa/cloud/audit-engine-evidence.py qa/provider-suites/compose-teardown.sh)
git diff --exit-code HEAD -- "${sources[@]}"
for source in "${sources[@]}"; do git ls-files --error-unmatch "$source" >/dev/null; done
export QA_AUDIT_CORRELATION=1
status=0
bash "$launcher" "$output" "$root/$suite/journey.mjs" || status=$?
git rev-parse HEAD >"$output/qa-commit.txt"
sha256sum "${sources[@]}" >"$output/harness-sha256.txt"
if [[ $status != 0 ]]; then exit "$status"; fi
python3 "$suite/check-engine.py" "$output"
