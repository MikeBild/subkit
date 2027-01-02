#!/usr/bin/env python3
"""Turn one nightly Clipper suite execution into its report folder.

usage: report.py <evidence-dir> <run-dir> <run-url> <qa-commit>

Writes into <run-dir>: the sanitized evidence files, harness.json (QA commit and
harness SHA-256), README.md (verdict per journey, cited expectation, observation)
and finding-candidates.json (one draft per failed journey). Candidates are not
issues: a reviewer dedupes and publishes them with qa/cloud/issues.py.
Never edits receipts.json; the final verdict per journey comes from
engine-evidence-check.json (forbidden Engine calls turn a pass into failed).
"""
import hashlib
import json
import shutil
import sys
from pathlib import Path

HARNESS = [
    "qa/exploratory/clipper-nightly/suite.mjs",
    "qa/exploratory/clipper-nightly/documented.mjs",
    "qa/exploratory/clipper-nightly/run.sh",
    "qa/exploratory/clipper-nightly/native_ui.py",
    "qa/exploratory/clipper-nightly/check-journeys.py",
    "qa/exploratory/clipper-nightly/report.py",
    "qa/exploratory/clipper-hosted/isolated-engine-origin.mjs",
    "qa/exploratory/clipper-hosted/approve_optional_host_permission.py",
    "qa/exploratory/clipper-hosted/package-lock.json",
    ".github/workflows/nightly-clipper-linux.yml",
]
COPY_SUFFIXES = {".json", ".jsonl", ".png", ".txt", ".sig", ".sha256"}
COPY_NAMES = {"SHA256SUMS", "SHA256SUMS.sig"}


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def main():
    evidence, run_dir, run_url, qa_commit = sys.argv[1:]
    evidence, run_dir = Path(evidence), Path(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)
    for item in sorted(evidence.iterdir()) if evidence.is_dir() else []:
        if item.is_file() and (item.suffix in COPY_SUFFIXES or item.name in COPY_NAMES):
            shutil.copy2(item, run_dir / item.name)
    (run_dir / "harness.json").write_text(json.dumps({
        "qa_commit": qa_commit,
        "harness_sha256": {path: sha256(path) for path in HARNESS if Path(path).is_file()},
    }, indent=2) + "\n")

    receipts = load(evidence / "receipts.json", {})
    check = load(evidence / "engine-evidence-check.json", {})
    checked = {entry["id"]: entry for entry in check.get("journeys", [])}
    release = receipts.get("release") or {}
    rows, candidates, summary = [], [], {"passed": 0, "failed": 0, "blocked": 0}
    for journey in receipts.get("journeys", []):
        evidence_check = checked.get(journey["id"], {})
        verdict = evidence_check.get("verdict") or journey.get("status") or "blocked"
        if verdict not in summary:
            verdict = "blocked"
        summary[verdict] += 1
        verified = evidence_check.get("verified")
        problems = [d["message"] for d in journey.get("deviations", [])]
        if journey.get("error"):
            problems.insert(0, journey["error"])
        problems += [f"Forbidden Engine call: {hit['method']} {hit['path']} {hit['status']} ({hit['rule']})"
                     for hit in evidence_check.get("forbidden_hits", [])]
        cites = "<br>".join(f"[L{e['line']}]({e['url']})" for e in journey.get("expected", []) if e.get("url"))
        rows.append(f"| `{journey['id']}` | {verdict} | {'yes' if verified else 'no'} | {cites} | "
                    + ("<br>".join(p.replace('|', '\\|') for p in problems) or "as documented") + " |")
        if verdict == "failed":
            candidates.append({
                "id": journey["id"],
                "title_draft": problems[0] if problems else journey["goal"],
                "release": release.get("tag"),
                "product_commit": release.get("commit"),
                "goal": journey["goal"],
                "expected": [e["quote"] for e in journey.get("expected", [])],
                "expected_urls": [e["url"] for e in journey.get("expected", []) if e.get("url")],
                "actual": problems,
                "details": {"error": journey.get("errorDetails"), "deviations": journey.get("deviations"),
                            "notes": journey.get("notes")},
                "evidence_files": journey.get("screenshots", []) + ["receipts.json", "engine.jsonl",
                                                                     "engine-evidence-check.json"],
                "evidence_verified": verified,
                "state": "candidate: dedupe against MikeBild/subkit issues, then publish with qa/cloud/issues.py",
            })
    (run_dir / "finding-candidates.json").write_text(json.dumps({
        "run_url": run_url, "release": release, "candidates": candidates}, indent=2) + "\n")
    window = receipts.get("window", {})
    lines = [
        f"# Nightly Web Clipper (Linux) · {release.get('tag', 'unknown release')}",
        "",
        f"Run: {run_url} · QA commit `{qa_commit}` · window {window.get('started_at')} to {window.get('finished_at')}.",
        f"Browser: {json.dumps(receipts.get('browser'))}. Suite status: {receipts.get('status')}"
        + (f" ({receipts.get('error')})" if receipts.get("error") else "") + ".",
        "",
        "Signed release assets were verified against the signed checksum manifest before the run "
        "(`release.json`, `loaded-archive.txt`, `running-engine.txt`). The expected behavior of each "
        f"journey is a quoted sentence of the [user guide]({receipts.get('guide')}) at the release commit. "
        "Each journey drives the released extension (native shortcut, native context menu, popup tab, "
        "settings page, native permission prompt) and reads the effect back over Engine HTTP as a "
        "separate administrator. `engine-evidence-check.json` matches every claimed Engine call against "
        "the timestamped Engine log and checks forbidden calls on negative legs.",
        "",
        f"Result: {summary['passed']} passed, {summary['failed']} failed, {summary['blocked']} blocked.",
        "",
        "| Journey | Verdict | Engine log verified | Expected (guide) | Observation |",
        "| --- | --- | --- | --- | --- |",
        *rows,
        "",
        "Failed journeys are finding candidates (`finding-candidates.json`), not issues. "
        "Dedupe them against MikeBild/subkit and publish with `qa/cloud/issues.py`. "
        "Blocked journeys are setup or harness states, never product statements.",
        "",
    ]
    (run_dir / "README.md").write_text("\n".join(lines))
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
