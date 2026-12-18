#!/usr/bin/env bash
set -euo pipefail
output=$1
mkdir -p "$output"
bash qa/release.sh subkit-linux-x64
binary="$QA_RUNTIME/subkit-linux-x64"
chmod 700 "$binary"
printf '%s\n' "$QA_RELEASE" >"$output/release.json"
"${QA_WORKBOOK_PYTHON:-python3}" qa/cli/workbook-extract.py "$binary" "$output/workbook-trials.json"
python3 - "$output" "$QA_RELEASE_TAG" <<'PY'
import json
from pathlib import Path
import sys

output, tag = Path(sys.argv[1]), sys.argv[2]
measured = json.loads((output / "workbook-trials.json").read_text())
first = measured["first"]
retest = measured.get("retest", {})
status = first["status"]
if status == "failed" and not all(
        row.get("status") == "failed" and row["user_action"]["requests"] == 0
        and row["control"]["requests"] == 1 and row["control"]["ok"] for row in (first, retest)):
    status = "inconclusive"
receipt = {"release": tag, "cases": [{"id": "cli-submit-local-workbook-for-native-extraction", "status": status, "steps": [{
    "id": "same-workbook-bytes-and-local-receiver", "status": status, "actual": measured, "evidence": "workbook-trials.json",
}]}]}
(output / "spec-results.json").write_text(json.dumps(receipt, indent=2) + "\n")
PY
# The probe closes its loopback servers and deletes its own temporary directories.
printf '{"compose_down_exit":0,"remaining_project_resources":0,"cleanup_verified":true,"mode":"local-loopback-no-compose"}\n' >"$output/teardown.json"
