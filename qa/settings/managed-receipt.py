"""Summarize independent outcomes from signed Settings executions."""
import json
from pathlib import Path
import sys

folder, tag = Path(sys.argv[1]), sys.argv[2]


def read(stage):
    path = folder / (stage + ".json")
    return json.loads(path.read_text()) if path.is_file() else []


def last(stage):
    return (read(stage) or [None])[-1]


def requests(stem):
    path = folder / f"log-probe-{stem}.jsonl"
    if not path.is_file():
        return None
    return sum(
        event.get("level") == "info" and event.get("module") == "http"
        and event.get("action") == "request.completed"
        for event in map(json.loads, path.read_text().splitlines())
    )


before, hot, restarted = map(requests, ("write-0", "write-1", "reopen-0"))
runtime = {"baseline_info_requests": before, "hot_info_requests": hot, "restarted_info_requests": restarted}
checked = last("check")
hot_verdict = "inconclusive"
if checked and checked.get("passed") and before and hot is not None and restarted is not None:
    hot_verdict = "passed" if hot == restarted == 0 else "failed"

overlay = [last(stage) for stage in ("overlay", "overlay-reopen")]
overlay_verdict = "inconclusive"
if all(row and "workspace" in row for row in overlay):
    overlay_verdict = "passed" if all(
        row["engine"]["value"] == "auto" and row["workspace"]["value"] == "dark"
        and row["workspace"]["meta"]["source"] == "tenant" for row in overlay
    ) else "failed"

pending, active = [last(stage) for stage in ("restart-only", "restart-only-reopen")]
restart_verdict = "inconclusive"
if pending and active:
    restart_verdict = "passed" if (
        pending["saved"] == 101 and pending["effective"]["value"] == 100
        and "errors.ring_size" in pending["pending_restart_fields"]
        and active["saved"] == active["effective"]["value"] == 101
        and active["pending_restart_fields"] == []
        and active["saved_revision"] == active["active_revision"]
    ) else "failed"

result = {
    "release": tag,
    "goals": {
        "hot-effective-log-level-and-runtime-output": {"status": hot_verdict, "cli_http": checked, **runtime},
        "workspace-overlay-survives-restart": {"status": overlay_verdict, "before_after_restart": overlay},
        "restart-required-setting": {"status": restart_verdict, "pending": pending, "activated": active},
    },
}
(folder / "settings-outcomes.json").write_text(json.dumps(result, indent=2) + "\n")
