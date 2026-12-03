#!/usr/bin/env python3
"""Decide whether the nightly macOS Desktop run is worth its minutes.

macOS minutes cost about ten times Linux minutes, and SubKit ships several releases a day.
The scheduled run therefore starts only when the Desktop under test changed:

- a manual dispatch always runs;
- no earlier hosted Desktop run: run;
- the same Desktop release as the last hosted run: run only on the weekly full day (Sunday, UTC);
- a newer release: run when the tag diff touches the Desktop app or its documented contract,
  or when the diff is unavailable; otherwise only on the weekly full day.

    should_run.py --tag v13.1.2 --event schedule     prints {"run": bool, "reason": str, "last": tag}
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "qa/coverage"))

RUNS = "reports/runs"
RUN_DIR = re.compile(r"^hosted-nightly-desktop-(v\d+\.\d+\.\d+)-(\d+)$")
WEEKLY_FULL_DAY = 6  # Sunday (datetime.weekday)
DESKTOP_PATHS = (
    "apps/desktop/",
    "apps/engine/src/http/reference/subkit-desktop",
)


def last_hosted_tag(root: Path) -> str | None:
    """Release of the newest hosted Desktop run that produced results."""
    runs = []
    for path in (root / RUNS).glob("hosted-nightly-desktop-*"):
        match = RUN_DIR.match(path.name)
        if match and ((path / "results.json").is_file() or (path / "admission.json").is_file()):
            runs.append((int(match.group(2)), match.group(1)))
    return max(runs)[1] if runs else None


def touches_desktop(files: list[str]) -> bool:
    return any(f.startswith(DESKTOP_PATHS) for f in files)


def decide(tag: str, event: str, last: str | None, now: datetime, compare) -> dict:
    weekly = now.weekday() == WEEKLY_FULL_DAY

    def result(run: bool, reason: str) -> dict:
        return {"run": run, "reason": reason, "last": last}

    if event != "schedule":
        return result(True, f"{event}: always runs")
    if last is None:
        return result(True, "no earlier hosted Desktop run")
    if last == tag:
        return result(weekly, "weekly full run" if weekly else f"Desktop {tag} already ran; next full run on Sunday")
    try:
        files = compare(last, tag).get("files") or []
    except Exception as error:  # the GitHub compare API failed: better one run too many
        return result(True, f"diff {last}...{tag} unavailable ({error.__class__.__name__})")
    import release_pin
    if len(files) >= release_pin.COMPARE_FILE_LIMIT:
        return result(True, f"diff {last}...{tag} truncated")
    if touches_desktop(files):
        return result(True, f"{last}...{tag} touches the Desktop app")
    return result(weekly, "weekly full run" if weekly else f"{last}...{tag} does not touch the Desktop app")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--tag", required=True)
    parser.add_argument("--event", required=True)
    args = parser.parse_args(argv)
    import release_pin
    decision = decide(args.tag, args.event, last_hosted_tag(ROOT), datetime.now(timezone.utc), release_pin.github_compare)
    print(json.dumps(decision))
    return 0


if __name__ == "__main__":
    sys.exit(main())
