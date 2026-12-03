"""Emit only explicitly permitted diagnostic fields from runtime output."""
import json
import os
import re
import sys

mode = sys.argv[1]
for line in sys.stdin:
    if mode == "cli":
        clean = line.strip()
        if clean in (os.environ.get("QA_VERSION"), "OK", "ok", "healthy", "ready"):
            print(clean)
        elif re.match(r"(?i)^(engine|profile|health|status|version|ready)\s*:", clean):
            print(clean.split(":", 1)[0] + ": [value omitted]")
        elif clean:
            print("[runtime line omitted]")
        continue
    if mode == "desktop":
        event = re.match(r"^[0-9T:.Z+-]+\s+(INFO|WARN|ERROR)\s+([a-z][a-z_.-]{0,64})(?:\s|$)", line)
        if event:
            print(json.dumps({"level": event[1], "event": event[2]}))
        continue
    try:
        item = json.loads(line.strip())
    except ValueError:
        continue
    if not isinstance(item, dict):
        continue
    fields = {
        "containers": ("Service", "State", "Health", "ExitCode"),
        "events": ("level", "module", "action"),
        "cli-debug": ("kind", "status", "duration_ms"),
    }[mode]
    allowed = {}
    for key in fields:
        value = item.get(key)
        if isinstance(value, int) or (
            isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_.:-]{1,80}", value)
            and not value.startswith(("wf_live_", "ghp_", "ghu_", "sk-"))
        ):
            allowed[key] = value
    if allowed:
        print(json.dumps(allowed))
