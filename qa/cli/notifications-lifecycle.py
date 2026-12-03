#!/usr/bin/env python3
"""Member notification-pause lifecycle; synthetic isolated workspace only."""
import datetime as dt
import json, os, subprocess, sys, urllib.error, urllib.request
from pathlib import Path

runtime = Path(os.environ["QA_RUNTIME"])
base, key = os.environ["QA_BASE"], os.environ["SUBKIT_API_KEY"]
cli = os.environ.get("SUBKIT_CLI", str(runtime / "subkit-linux-x64"))
evidence = runtime / "evidence" / "notifications-lifecycle.json"
events = []

def request(path, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, method=method, data=data,
        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as error:
        return error.code, {}

def record(step, action, expected, actual, status):
    events.append({"step": step, "action": action, "expected": expected, "actual": actual, "status": status})
    subprocess.run(["python3", "qa/spec-result.py", "--case", "member-notification-lifecycle",
        "--title", "Member controls notification delivery", "--step", step, "--action", action,
        "--expected", expected, "--actual", json.dumps(actual), "--status", status,
        "--evidence", "notifications-lifecycle.json"], env=os.environ, check=True)

def cli_inbox():
    env = dict(os.environ, HOME=str(runtime / "home"), SUBKIT_ENGINE_URL=base, NO_UPDATE_CHECK="1", NO_COLOR="1")
    result = subprocess.run([cli, "notifications", "inbox", "list", "--all", "--json"],
        env=env, text=True, capture_output=True, timeout=60, check=True)
    value = json.loads(result.stdout)
    return len(value.get("items", []) if isinstance(value, dict) else value if isinstance(value, list) else [])

failed = False
paused_by_test = False
try:
    status, before = request("/v1/identity/me/notification-pause")
    baseline = status == 200 and isinstance(before.get("paused"), bool)
    record("baseline", "Read signed-in member pause state", "200 with boolean paused", {"status": status, "paused": before.get("paused")}, "passed" if baseline else "failed")
    if not baseline: failed = True; raise RuntimeError("baseline unavailable")
    until = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(minutes=10)).isoformat().replace("+00:00", "Z")
    status, pause = request("/v1/identity/me/notification-pause", "PUT", {"until": until})
    paused_by_test = status == 200 and pause.get("paused") is True
    record("pause", "Pause this synthetic member's notifications", "200 and paused true", {"status": status, "paused": pause.get("paused")}, "passed" if paused_by_test else "failed")
    if not paused_by_test: failed = True
    count = cli_inbox()
    record("cli-inbox", "Read inbox through released CLI", "valid JSON inbox response", {"items": count}, "passed")
finally:
    if paused_by_test:
        status, after = request("/v1/identity/me/notification-pause", "DELETE")
        resumed = status == 200 and after.get("paused") is False
        record("resume", "Resume member notifications", "200 and paused false", {"status": status, "paused": after.get("paused")}, "passed" if resumed else "failed")
        failed |= not resumed
    evidence.parent.mkdir(parents=True, exist_ok=True)
    evidence.write_text(json.dumps({"schema_version": 1, "events": events}, indent=2) + "\n")
if failed: sys.exit(1)
