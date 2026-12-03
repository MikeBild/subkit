#!/usr/bin/env bash
# Run the signed CLI-administration journey as a recurring Cloud regression.
set -euo pipefail
umask 077

root=$(cd "$(dirname "$0")/.." && pwd)
output=${1:?supply an empty evidence directory}
mkdir -p "$output"
test -z "$(find "$output" -mindepth 1 -maxdepth 1 -print -quit)"
: "${QA_RELEASE_TAG:?runner must provide the exact resolved release tag}"

# The journey writes its receipt in a finally block. Project it if present even
# when the signed launcher failed, then faithfully return the launcher status.
set +e
bash "$root/exploratory/installed-cockpit-positive/run.sh" \
  "$output" "$root/exploratory/cli-admin/journey.mjs"
launcher_status=$?
set -e

projection_status=0
if [[ "$launcher_status" -eq 0 && ! -f "$output/business-receipt.json" ]]; then
  echo "successful CLI administration launcher produced no receipt" >&2
  exit 1
fi
if [[ -f "$output/business-receipt.json" ]]; then
  set +e
  python3 - "$output/business-receipt.json" "$output/spec-results.json" "$QA_RELEASE_TAG" "$launcher_status" <<'PY'
import json
import sys
from pathlib import Path

source, destination = map(Path, sys.argv[1:3])
expected_release = sys.argv[3]
launcher_status = int(sys.argv[4])
report = json.loads(source.read_text())
expected_ids = {
    "cli-admin-provision-named-automation-identity",
    "cli-admin-delegate-workflow-inventory-read",
    "cli-admin-retarget-paused-outbound-subscription",
}
if report.get("release") != expected_release:
    raise SystemExit("CLI administration receipt release differs from resolved release")
rows = report.get("cases")
if not isinstance(rows, list):
    raise SystemExit("CLI administration receipt cases are missing")
observed_ids = [row.get("id") for row in rows]
if len(observed_ids) != len(set(observed_ids)) or not set(observed_ids) <= expected_ids:
    raise SystemExit("CLI administration receipt has unknown or duplicate case IDs")
if launcher_status == 0 and set(observed_ids) != expected_ids:
    raise SystemExit("successful launcher requires all expected CLI administration cases")
cases = []
for row in rows:
    status = row.get("status")
    if status not in {"passed", "failed", "blocked", "inconclusive"}:
        raise SystemExit("invalid CLI administration case status")
    actual = {key: row[key] for key in ("before", "after", "consumer", "delivery_count", "error") if key in row}
    actual["cli_exits"] = [entry["exit"] for entry in row["cli"]]
    actual["http_statuses"] = [entry["status"] for entry in row["http"]]
    cases.append({
        "id": row["id"],
        "status": status,
        "steps": [{
            "id": row["id"] + "-independent-readback",
            "status": status,
            "expected": row["expected"],
            "actual": actual,
            "evidence": "business-receipt.json",
            "assertion_source": "qa/exploratory/cli-admin/journey.mjs",
        }],
    })
for case_id in sorted(expected_ids - set(observed_ids)):
    cases.append({"id": case_id, "status": "inconclusive", "steps": []})
destination.write_text(json.dumps({"release": report["release"], "cases": cases}, indent=2) + "\n")
PY
  projection_status=$?
  set -e
fi

if [[ "$launcher_status" -ne 0 ]]; then
  exit "$launcher_status"
fi
exit "$projection_status"
