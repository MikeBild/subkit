"""Check that a re-resolved release still names the runner's subject.

Desktop assets publish minutes after the release, so a later resolve may list
more assets than the runner saw. Every other field and every asset the runner
knew must stay the same.
"""

import json
import os
from pathlib import Path
import sys

GROWING = ("asset_digests", "asset_sizes")


def differences(runner, resolved):
    changed = []
    for key in sorted(set(runner) | set(resolved)):
        if key in GROWING:
            before = runner.get(key) or {}
            after = resolved.get(key) or {}
            changed += [f"{key}.{name}" for name in sorted(before) if after.get(name) != before[name]]
        elif key not in runner:
            changed.append(key)
        elif runner[key] != resolved.get(key):
            changed.append(key)
    return changed


def resolved_release(path):
    for line in Path(path).read_text().splitlines():
        if line.startswith("release="):
            return json.loads(line.removeprefix("release="))
    raise SystemExit("release provenance check: the resolve output names no release")


if __name__ == "__main__":
    changed = differences(json.loads(os.environ["QA_RELEASE"]), resolved_release(sys.argv[1]))
    if changed:
        raise SystemExit("differing fields: " + ", ".join(changed))
