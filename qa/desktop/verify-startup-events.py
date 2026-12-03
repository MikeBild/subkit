#!/usr/bin/env python3
"""Verify Desktop startup events from a process-bound Electron log delta."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--log-dir", type=Path, required=True)
parser.add_argument("--events", type=Path, required=True)
parser.add_argument("--sources", type=Path, required=True)
parser.add_argument("--output", type=Path, required=True)
args = parser.parse_args()

log_dir = args.log_dir.resolve()
events_path = args.events.resolve()
sources_path = args.sources.resolve()
expected = {"app.ready", "window.connect.created"}
observed = set()
malformed = 0
for line in events_path.read_text(encoding="utf-8").splitlines():
    try:
        value = json.loads(line)
    except json.JSONDecodeError:
        malformed += 1
        continue
    if isinstance(value, dict) and isinstance(value.get("event"), str):
        observed.add(value["event"])

try:
    sources = json.loads(sources_path.read_text(encoding="utf-8"))
except (OSError, json.JSONDecodeError) as error:
    sources = {"status": "invalid", "reason": type(error).__name__}
files = sources.get("files") if isinstance(sources, dict) else None
valid_source = (
    isinstance(sources, dict)
    and sources.get("scope") == "electron_default_log_delta"
    and sources.get("status") == "ready"
    and isinstance(sources.get("launch_pid"), int)
    and sources.get("launch_pid") == sources.get("exclusive_main_pid")
    and sources.get("baseline_status") == "ready"
    and sources.get("rejected") == []
    and isinstance(files, list)
    and bool(files)
)
source_files = []
if isinstance(files, list):
    for item in files:
        name = item.get("name") if isinstance(item, dict) else None
        if isinstance(name, str) and name:
            source_files.append(name)
missing = sorted(expected - observed)
report = {
    "schema_version": 2,
    "scope": "electron_default_log_delta",
    "logDirectory": log_dir.name,
    "sourceLogCount": len(source_files),
    "sourceLogs": source_files,
    "sourceStatus": sources.get("status") if isinstance(sources, dict) else "invalid",
    "launchPidRecorded": valid_source,
    "requiredEvents": sorted(expected),
    "observedEvents": sorted(observed & expected),
    "malformedSanitizedLines": malformed,
    "status": "passed" if valid_source and not missing else "failed",
}
if not valid_source:
    report["sourceError"] = "process_bound_log_delta_missing_or_invalid"
if missing:
    report["missingEvents"] = missing
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
if report["status"] != "passed":
    raise SystemExit("Missing fresh launch startup proof: " + ", ".join(missing or [report["sourceError"]]))
