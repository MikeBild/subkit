"""Adapt task-budget observations to the existing reviewed goal identifiers."""
import json
from pathlib import Path
import sys

CASES = {
    "round-limit-result-is-reviewable": (
        "task-round-limit-review-result-on-last-turn", "Review the result available at the last round",
    ),
    "round-limit-without-result-can-start-again": (
        "task-round-limit-retry-after-exhaustion-without-result", "Retry after reaching the round limit without a result",
    ),
    "daily-due-run-does-not-wait-for-previous-result": (
        "task-daily-due-run-proceeds-with-previous-result-unresolved", "Run the next daily occurrence with the previous result unresolved",
    ),
    "schedule-history-opens-linked-run": (
        "task-schedule-history-open-run-action-missing", "Open the linked run from schedule history",
    ),
}


def receipt(report, tag):
    if report.get("release") != tag:
        raise ValueError("task-budget observation release does not match signed release")
    observations = {row["id"]: row for row in report["cases"]}
    cases = []
    for observed_id, (case_id, title) in CASES.items():
        observation = observations.get(observed_id)
        status = observation["status"] if observation else "inconclusive"
        cases.append({
            "id": case_id, "title": title, "status": status,
            "steps": [{
                "id": observed_id, "status": status, "evidence": "observations.json",
                "actual": observation or {"diagnostic": "Case was not reached"},
            }],
        })
    return {"release": tag, "cases": cases}


if __name__ == "__main__":
    print(json.dumps(receipt(json.loads(Path(sys.argv[1]).read_text()), sys.argv[2]), indent=2))
