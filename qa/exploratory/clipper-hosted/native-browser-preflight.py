#!/usr/bin/env python3
"""Record native Chrome availability without reading page content."""
import json
import sys
import time
from pathlib import Path

import pyatspi

BROWSERS = {"Chromium", "Chromium Browser", "Google Chrome", "Google Chrome for Testing", "Chrome", "Chrome for Testing"}


def browser_windows():
    desktop = pyatspi.Registry.getDesktop(0)
    for app in desktop:
        if app.name not in BROWSERS or app.getRoleName() != "application":
            continue
        roles = set()
        pending = [app]
        while pending:
            node = pending.pop()
            role = node.getRoleName()
            if role.startswith("document") or role in {"web", "html content"}:
                continue
            if role in {"frame", "tool bar", "entry"}:
                state = node.getState()
                if state.contains(pyatspi.STATE_VISIBLE) and state.contains(pyatspi.STATE_SHOWING):
                    roles.add(role)
            pending.extend(node)
        yield {"application": app.name, "visibleNativeRoles": sorted(roles)}


deadline = time.monotonic() + 10
while True:
    browsers = list(browser_windows())
    ready = any({"frame", "tool bar", "entry"} <= set(row["visibleNativeRoles"]) for row in browsers)
    if ready or time.monotonic() >= deadline:
        break
    time.sleep(0.25)

receipt = {"status": "passed" if ready else "blocked", "interpreter": sys.executable, "browsers": browsers}
Path(sys.argv[1]).write_text(json.dumps(receipt, indent=2) + "\n")
raise SystemExit(0 if ready else 77)
