#!/usr/bin/env python3
"""Check every journey's quoted expectation against the release under test.

usage: expectations.py <product source root at the release commit>

Prints one JSON object (used by the nightly workflow as a job output):
  {"min_server": "<MIN_SERVER_VERSION of that release>",
   "skip": {"<journey id>": "<reason>"},        # a quote no longer exists in this release
   "lines": {"<journey id>": [[file, line], ...]}}  # where each quote is in this release

Line numbers move between releases, so a quote counts when it appears anywhere in the cited
file. A journey whose quoted promise is gone is skipped with the reason, never run against
an expectation the release no longer makes (and never loosened to fit).
"""
import json
import os
import re
import sys
import urllib.request
from pathlib import Path
from urllib.error import HTTPError

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import journeys as catalog  # noqa: E402

CONTRACT = "apps/desktop/src/shared/server-contract.ts"


def locate(text: str, quote: str, cited_line: int | None = None) -> int | None:
    lines = text.splitlines()
    # Several components share a label. Prefer the cited occurrence before searching older releases.
    if cited_line and 1 <= cited_line <= len(lines) and quote in lines[cited_line - 1]:
        return cited_line
    for index, line in enumerate(lines):
        if quote in line:
            return index + 1
    # Quotes may span the wrapped lines of one i18n entry.
    joined = "\n".join(lines)
    position = joined.find(quote)
    return joined.count("\n", 0, position) + 1 if position >= 0 else None


def check(root: Path, release_commit: str | None = None) -> dict:
    if release_commit is not None and not re.fullmatch(r"[0-9a-f]{40}", release_commit):
        raise ValueError("Desktop expectation lookup requires the signed release's full commit")
    cache: dict[str, str | None] = {}

    def source(path):
        if path not in cache:
            try:
                cache[path] = (root / path).read_text()
            except FileNotFoundError:
                cache[path] = None
                if release_commit and path == catalog.LOCAL_SERVERS:
                    # The nightly's source subset predates the optional command chapter.
                    url = f"https://raw.githubusercontent.com/MikeBild/subkit/{release_commit}/{path}"
                    try:
                        with urllib.request.urlopen(url, timeout=30) as response:
                            cache[path] = response.read().decode("utf-8")
                    except HTTPError as error:
                        if error.code != 404:
                            raise
        return cache[path]

    contract = source(CONTRACT) or ""
    match = re.search(r'MIN_SERVER_VERSION\s*=\s*"([0-9]+\.[0-9]+\.[0-9]+)"', contract)
    result = {"min_server": match[1] if match else None, "skip": {}, "lines": {}}
    for journey in catalog.JOURNEYS:
        found, missing = [], []
        for path, cited_line, quote in journey.basis:
            text = source(path)
            line = locate(text, quote, cited_line) if text is not None else None
            (found if line else missing).append([path, line] if line else quote)
        result["lines"][journey.id] = found
        if missing:
            result["skip"][journey.id] = ("skipped: the release no longer contains the quoted expectation "
                                          + "; ".join(f"“{q[:80]}”" for q in missing))
    return result


if __name__ == "__main__":
    release = json.loads(os.environ.get("RELEASE") or "{}")
    print(json.dumps(check(Path(sys.argv[1]), release.get("product_commit")), separators=(",", ":")))
