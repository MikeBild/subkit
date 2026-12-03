#!/usr/bin/env python3
"""Append one directly observed QA assertion to the run evidence."""
import argparse, json, os
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--case", required=True)
parser.add_argument("--title", required=True)
parser.add_argument("--step", required=True)
parser.add_argument("--action", required=True)
parser.add_argument("--expected", required=True)
parser.add_argument("--actual", required=True)
parser.add_argument("--status", choices=("passed", "failed", "inconclusive"), required=True)
parser.add_argument("--evidence", required=True)
args = parser.parse_args()

root = Path(os.environ["QA_RUNTIME"]) / "evidence"
root.mkdir(parents=True, exist_ok=True)
target = root / "spec-results.json"
payload = {"release": os.environ["QA_RELEASE_TAG"], "cases": []}
if target.exists():
    payload = json.loads(target.read_text())
case = next((item for item in payload["cases"] if item["id"] == args.case), None)
if case is None:
    case = {"id": args.case, "title": args.title, "steps": []}
    payload["cases"].append(case)
case["steps"].append({
    "id": args.step,
    "action": args.action,
    "expected": args.expected,
    "actual": args.actual,
    "status": args.status,
    "evidence": args.evidence,
})
target.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n")
