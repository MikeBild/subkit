#!/usr/bin/env python3
"""Portable synthetic replay for the guarded native welcome-click fallback.

This validates the decision contract before a paid macOS run.  It does not
exercise CGEvent and therefore cannot claim a native interaction result.
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "qa/desktop/normal-desktop-signin.swift"
FIXTURE = ROOT / "qa/desktop/fixtures/normal-signin-mouse-guards.json"


def verdict(row: dict) -> str:
    if row["frontmost_pid"] != row["app_pid"]:
        return "foreign-frontmost-application"
    if row["target_pid"] != row["app_pid"]:
        return "target-not-owned-by-desktop"
    if not row["same_focused_window"] or not row["positive_bounds"]:
        return "target-not-in-focused-app-window-or-no-bounds"
    if not row["hit_is_target_or_descendant"]:
        return "ax-hit-test-did-not-resolve-unique-target"
    if row["hit_pid"] != row["app_pid"]:
        return "hit-test-foreign-process"
    return "guard-passed"


def main() -> None:
    source = SOURCE.read_text(encoding="utf-8")
    required = [
        'guard key == "welcome"',
        "NSWorkspace.shared.frontmostApplication?.processIdentifier == appPID",
        "AXUIElementGetPid(target, &targetPID)",
        "CFEqual(targetWindow, focusedWindow)",
        "AXUIElementCopyElementAtPosition",
        "isSelfOrAncestor(hit, of: target)",
        "hit-test-foreign-process",
        "mouse-click-posted",
    ]
    missing = [needle for needle in required if needle not in source]
    if missing:
        raise SystemExit("missing fail-closed mouse guard: " + ", ".join(missing))
    rows = json.loads(FIXTURE.read_text(encoding="utf-8"))
    failures = [
        f'{row["id"]}: expected {row["expected"]}, got {verdict(row)}'
        for row in rows if verdict(row) != row["expected"]
    ]
    if failures:
        raise SystemExit("; ".join(failures))
    print(json.dumps({
        "status": "passed",
        "suite": "normal_signin_mouse_guard_synthetic_replay",
        "cases": [{"id": row["id"], "status": "passed"} for row in rows],
        "native_execution": False,
    }))


if __name__ == "__main__":
    main()
