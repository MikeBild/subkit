#!/usr/bin/env bash
set -euo pipefail
output=${1:?supply an empty evidence directory}
status=0
bash qa/twilio/run.sh "$output" || status=$?
[[ -s "$output/observations.json" ]] || exit "$status"
python3 - "$output" <<'PY'
import json
import os
import sys
from pathlib import Path

output = Path(sys.argv[1])
report = json.loads((output / "observations.json").read_text())
if report["release"] != os.environ["QA_RELEASE_TAG"]:
    raise SystemExit("Twilio observations differ from the runner release")
verdicts = {"passed": "passed", "passed_with_explicit_configuration": "passed", "failed": "failed"}
cases = []
for row in report["cases"]:
    verdict = verdicts.get(row["status"], "inconclusive")
    actual = {key: row[key] for key in ("actual", "measurements", "shipped_provider_outcome",
                                      "product_discrepancy", "diagnostic", "error", "cli_failure") if key in row}
    actual["observed_variant_outcome"] = row["status"]
    cases.append({
        "id": row["id"],
        "status": verdict,
        "steps": [{
            "id": row["id"] + "-provider-readback",
            "status": verdict,
            "expected": row["expected"],
            "actual": actual,
            "evidence": "observations.json",
            "assertion_source": "qa/twilio/journey.mjs",
        }],
    })
(output / "spec-results.json").write_text(json.dumps({"release": report["release"], "cases": cases}, indent=2) + "\n")
PY
# A measured product failure makes the original journey exit 1. Only a
# complete receipt and the runner's independent cleanup gate can classify it.
if (( status != 0 )); then
  jq -e '(.cases | length) == 3 and any(.cases[]; .status == "failed") and all(.cases[]; .status == "failed" or .status == "passed")' \
    "$output/spec-results.json" >/dev/null || exit "$status"
fi
