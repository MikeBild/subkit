"""Project real engine logs for the recorded Setup policy operation windows."""
import json
from pathlib import Path
import sys

destination = Path(sys.argv[1])
record = destination / "operation-windows.json"
if not record.is_file():
    sys.exit(0)
windows = json.loads(record.read_text())
rows = {"552": [], "553": []}
audit_actions = {
    "user.setup_updated", "workspace.approval_policy_changed",
}
routes = {
    "/v1/identity/me/setup", "/v1/workspace/approval-policy", "/v1/audit-log",
}

for line in sys.stdin:
    timestamp, _, body = line.partition(" ")
    if len(timestamp) < 24:
        continue
    timestamp = timestamp[:23] + "Z"
    try:
        item = json.loads(body)
    except ValueError:
        continue
    if not isinstance(item, dict):
        continue
    module, action = item.get("module"), item.get("action")
    if module == "audit" and action in audit_actions:
        event = {"timestamp": timestamp, "module": module, "action": action}
    elif module == "http" and action in {"request.completed", "request.started"} and item.get("path") in routes:
        if item.get("method") not in {"GET", "PUT"}:
            continue
        event = {"timestamp": timestamp, "module": module, "action": action,
                 "method": item["method"], "route_segments": item["path"].split("/")[1:]}
        event.update({key: item[key] for key in ("status", "duration_ms")
                      if type(item.get(key)) is int})
    else:
        continue
    for name, window in windows.items():
        if "to" in window and window["from"] <= timestamp <= window["to"]:
            issue = name.split("-", 1)[0]
            rows[issue].append(dict(event, window=name))

for issue, events in rows.items():
    if events:
        (destination / f"runtime-{issue}.jsonl").write_text(
            "".join(json.dumps(event) + "\n" for event in events))
