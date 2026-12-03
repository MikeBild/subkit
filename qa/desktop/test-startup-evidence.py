#!/usr/bin/env python3
"""Regression fixture for process-bound macOS Electron startup log deltas."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SNAPSHOT = ROOT / "qa/desktop/snapshot-startup-logs.py"
COLLECTOR = ROOT / "qa/desktop/collect-startup-logs.py"
VERIFIER = ROOT / "qa/desktop/verify-startup-events.py"
STARTUP = ROOT / "qa/desktop.sh"


def run(command):
    return subprocess.run(command, capture_output=True, text=True, check=False)


def snapshot(log_dir, baseline):
    return run([sys.executable, str(SNAPSHOT), "--log-dir", str(log_dir), "--output", str(baseline)])


def collect(log_dir, baseline, events, sources, pid=4242):
    return run([
        sys.executable, str(COLLECTOR), "--log-dir", str(log_dir), "--baseline", str(baseline),
        "--events", str(events), "--source-output", str(sources),
        "--pid", str(pid), "--exclusive-main-pid", str(pid),
    ])


def verify(log_dir, events, sources, output):
    return run([
        sys.executable, str(VERIFIER), "--log-dir", str(log_dir),
        "--events", str(events), "--sources", str(sources), "--output", str(output),
    ])


with tempfile.TemporaryDirectory(prefix="qa-startup-evidence-") as name:
    root = Path(name)
    logs = root / "Library/Logs/SubKit"
    logs.mkdir(parents=True)
    # Existing account-wide content is baseline-only: it must never be selected
    # even if it contains the expected event names.
    live = logs / "subkit.log"
    live.write_text(
        "2026-01-01T00:00:00Z INFO  app.ready secret=stale-secret\n"
        "2026-01-01T00:00:00Z INFO  window.connect.created\n"
    )
    baseline = root / "baseline.json"
    assert snapshot(logs, baseline).returncode == 0
    events, sources, output = root / "events.jsonl", root / "sources.json", root / "report.json"
    assert collect(logs, baseline, events, sources).returncode == 0
    rejected = verify(logs, events, sources, output)
    assert rejected.returncode != 0
    report = json.loads(output.read_text())
    assert report["status"] == "failed"
    assert report["sourceLogCount"] == 0

    # Rotation preserves the old inode in subkit.log.1 and appends fresh events
    # to a new main file. The collector selects only the new file.
    rotated = logs / "subkit.log.1"
    live.rename(rotated)
    live.write_text(
        "2026-11-24T01:02:03Z INFO  app.ready token=synthetic-secret\n"
        "2026-11-24T01:02:04Z INFO  window.connect.created email=member@example.test\n"
    )
    accepted_collect = collect(logs, baseline, events, sources, pid=8765)
    assert accepted_collect.returncode == 0, accepted_collect.stderr
    observed = events.read_text()
    assert "app.ready" in observed and "window.connect.created" in observed
    assert "synthetic-secret" not in observed and "member@example.test" not in observed
    source = json.loads(sources.read_text())
    assert source["scope"] == "electron_default_log_delta"
    assert source["launch_pid"] == 8765
    assert {item["name"] for item in source["files"]} == {"subkit.log"}
    accepted = verify(logs, events, sources, output)
    assert accepted.returncode == 0, accepted.stderr
    report = json.loads(output.read_text())
    assert report["status"] == "passed"
    assert report["sourceLogCount"] == 1

    assert report["sourceLogs"] == ["subkit.log"]

    # Preserve the inode while replacing the bytes below the prior boundary.
    assert snapshot(logs, baseline).returncode == 0
    old_size = live.stat().st_size
    with live.open("wb") as handle:
        handle.write(b"x" * old_size + b"replacement\n")
    assert collect(logs, baseline, events, sources).returncode == 0
    assert any(row["reason"] == "tracked_prefix_changed"
               for row in json.loads(sources.read_text())["rejected"])
    assert verify(logs, events, sources, output).returncode != 0

    outside = root / "replacement"
    logs.rename(outside)
    logs.symlink_to(outside, target_is_directory=True)
    assert collect(logs, baseline, events, sources).returncode != 0

startup = STARTUP.read_text()
assert 'HOME="$log_home"' not in startup
assert 'snapshot-startup-logs.py --log-dir "$log_dir"' in startup
assert 'collect-startup-logs.py' in startup
assert '--exclusive-main-pid "$pid"' in startup
assert 'pgrep -x "$executable"' in startup
print("Desktop startup evidence accepts only a process-bound, redacted post-launch log delta")
