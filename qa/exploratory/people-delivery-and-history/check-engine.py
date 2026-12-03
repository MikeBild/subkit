"""Check that observed requests came from the Engine in this run."""
import json
from collections import Counter
from datetime import datetime
from pathlib import Path
import sys
from urllib.parse import urlsplit

output = Path(sys.argv[1])
report = json.loads((output / "result.json").read_text())
events = [json.loads(line) for line in (output / "engine.jsonl").read_text().splitlines()]
parse = datetime.fromisoformat
start, end = parse(report["started"]), parse(report["ended"])
window = [event for event in events if start <= parse(event["ts"]) <= end]
started = Counter((event.get("method"), event.get("path"), event.get("status")) for event in window)
expected = Counter((row["method"], urlsplit(row["path"]).path, row["status"]) for row in report["receipts"])
assert not (expected - started), f"Missing Engine request evidence: {expected - started}"
execution_ids = {
    event["execution_id"] for event in window if event.get("execution_id")
}
for case in report["cases"]:
    if "execution" in case["observed"]:
        assert case["observed"]["execution"]["id"] in execution_ids
(output / "evidence-check.json").write_text(json.dumps({
    "matched_requests": sum(expected.values()),
    "execution_ids": sorted(execution_ids),
    "start": report["started"],
    "end": report["ended"],
}, indent=2) + "\n")
