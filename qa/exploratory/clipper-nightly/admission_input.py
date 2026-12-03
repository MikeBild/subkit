#!/usr/bin/env python3
"""Write admission-input.json (qa/coverage/auto_admit.py) for one nightly Web Clipper run folder.

usage: admission_input.py <run-dir> <run-url>

Verdicts come from engine-evidence-check.json (the same source report.py uses); a journey is
evidence_ok only when its claimed Engine calls were verified against the timestamped Engine log.
"""
import json
import re
import sys
from pathlib import Path

SUITE = Path(__file__).resolve().parent / "suite.mjs"
QA_BLOB = "https://github.com/MikeBild/subkit-qa/blob"


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def main():
    run_dir, run_url = Path(sys.argv[1]), sys.argv[2]
    receipts = load(run_dir / "receipts.json", {})
    check = load(run_dir / "engine-evidence-check.json", {})
    release_json = load(run_dir / "release.json", {})
    harness = load(run_dir / "harness.json", {})
    checked = {entry["id"]: entry for entry in check.get("journeys", [])}
    release = receipts.get("release") or {}
    source = SUITE.read_text().splitlines()
    journeys = []
    for journey in receipts.get("journeys", []):
        entry = checked.get(journey["id"], {})
        verdict = entry.get("verdict") or journey.get("status") or "blocked"
        line = next((i + 1 for i, text in enumerate(source) if f"id: '{journey['id']}'" in text), 1)
        matched = [f"{m['method']} {m['path']} {m['status']}" for m in entry.get("matched", [])]
        journeys.append({
            "id": journey["id"], "status": verdict, "persona": "Web Clipper collector",
            "goal": journey.get("goal", journey["id"]), "action": journey.get("goal", journey["id"]),
            "expected": " ".join(f"“{e['quote']}”" for e in journey.get("expected", [])),
            "outcome_readback": f"Verdict {verdict}; Engine log verified: {bool(entry.get('verified'))}; "
                                f"matched Engine calls: {', '.join(matched) or 'none'}.",
            "evidence_ok": bool(entry.get("verified")),
            "artifact": "receipts.json",
            "source_proof": {"path": "qa/exploratory/clipper-nightly/suite.mjs", "line": line,
                             "url": f"{QA_BLOB}/{harness.get('qa_commit')}/qa/exploratory/clipper-nightly/suite.mjs#L{line}",
                             "excerpt": "\n".join(source[line - 1:line + 8])},
        })
    document = {
        "producer": "Web Clipper", "run_url": run_url,
        "release": {"tag": release.get("tag"), "commit": release.get("commit"), "release_id": release_json.get("release_id")},
        "evidence_ok": bool(check.get("verified")) and bool(re.fullmatch(r"[0-9a-f]{40}", release.get("commit") or "")),
        "surface": "Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback",
        "fixture_scope": "Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed "
                         "checksum manifest, isolated Engine with timestamped Engine log.",
        "journeys": journeys,
    }
    (run_dir / "admission-input.json").write_text(json.dumps(document, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({"journeys": len(journeys), "evidence_ok": document["evidence_ok"]}))


if __name__ == "__main__":
    main()
