"""Match sanitized Engine log entries to the observed journey operations."""
from collections import Counter
import json
from pathlib import Path
import sys

directory = Path(sys.argv[1])
start, end = sys.argv[2:]
result = directory / "result.json"
if not result.is_file():
    sys.exit(0)
report = json.loads(result.read_text())
requests = Counter(
    (row["method"], row["path"], row["status"])
    for case in report["cases"] for row in case["requests"]
)
executions = {
    (row["path"].removeprefix("/v1/hooks/"), row["id"], row["data"]["execution_id"])
    for case in report["cases"] for row in case["operations"]
    if "path" in row and row["data"].get("execution_id")
}
observed = Counter()
accepted = set()
with (directory / "engine-events.jsonl").open("w") as output:
    for line in sys.stdin:
        stamp, _, payload = line.partition(" ")
        stamp = stamp[:23] + "Z"
        if not start <= stamp <= end:
            continue
        try:
            event = json.loads(payload)
        except ValueError:
            continue
        action = event.get("action")
        if event.get("module") == "http" and action == "request.completed":
            key = tuple(event.get(field) for field in ("method", "path", "status"))
            if key not in requests:
                continue
            observed[key] += 1
            saved = {"method": key[0], "path": key[1], "status": key[2]}
        elif event.get("module") == "webhooks.inbound" and action == "inbound.accepted":
            key = tuple(event.get(field) for field in ("slug", "webhook_id", "execution_id"))
            if key not in executions:
                continue
            accepted.add(key)
            saved = {"slug": key[0], "webhook_id": key[1], "execution_id": key[2]}
        else:
            continue
        output.write(json.dumps({"timestamp": stamp, "action": action, **saved}) + "\n")
missing = list((requests - observed).items())
unexpected = list((observed - requests).items())
missing_executions = sorted(executions - accepted)
proof = {"from": start, "to": end, "matched_requests": sum(observed.values()),
         "matched_executions": sorted(accepted), "missing_requests": missing,
         "unexpected_requests": unexpected, "missing_executions": missing_executions}
(directory / "engine-proof.json").write_text(json.dumps(proof, indent=2) + "\n")
sys.exit(bool(missing or unexpected or missing_executions))
