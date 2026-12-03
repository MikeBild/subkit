"""Verify outbound removal route receipts and execution IDs against Engine logs."""
from collections import Counter
import json
from pathlib import Path
import sys

directory = Path(sys.argv[1])
report = json.loads((directory / "observations.json").read_text())
window = report["log_window"]
expected = Counter((row["method"], row["path"], row["status"]) for row in window["operations"])
refused = {item for case in report["cases"] for item in case.get("refused", [])}
execution_ids = {item: "failed" if item in refused else "succeeded" for case in report["cases"] for item in case.get("executions", [])}
expected_count = sum(case.get("expected_execution_count", 3) for case in report["cases"])
observed = Counter()
ambient_bootstrap = Counter()
claimed_routes = {receipt[:2] for receipt in expected}
finished = set()
for line in (directory / "engine.jsonl").read_text().splitlines():
    event = json.loads(line)
    if not window["from"] <= event["ts"] <= window["to"]:
        continue
    if (event["module"], event["action"]) == ("http", "request.completed"):
        match = (event.get("method"), event.get("path"), event.get("status"))
        if match[:2] in claimed_routes:
            if match[:2] == ("GET", "/v1/cockpit/bootstrap") and observed[match] >= expected[match]:
                # Cockpit's own application bootstrap runs before the explicit CSRF read.
                ambient_bootstrap[match[2]] += 1
            else:
                observed[match] += 1
    if event["module"] == "execution":
        execution_id = event.get("execution_id")
        if execution_id in execution_ids and event["action"] == "execution." + execution_ids[execution_id]:
            finished.add(execution_id)
proof = {
    "from": window["from"], "to": window["to"],
    "ambient_cockpit_bootstrap_requests": dict(ambient_bootstrap),
    "matched_requests": sum((observed & expected).values()),
    "missing_requests": list((expected - observed).items()),
    "unexpected_requests": list((observed - expected).items()),
    "completed_executions": sorted(finished),
    "missing_executions": sorted(set(execution_ids) - finished),
}
(directory / "engine-proof.json").write_text(json.dumps(proof, indent=2) + "\n")
sys.exit(not expected or len(execution_ids) != expected_count or any(
    proof[key] for key in ("missing_requests", "unexpected_requests", "missing_executions")
))
