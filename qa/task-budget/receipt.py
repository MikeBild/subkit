"""Adapt task-budget observations to the existing reviewed goal identifiers."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "cloud"))
from stopped import describe, read, stop_of  # noqa: E402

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


def receipt(report, tag, folder):
    """A suite that stopped before its journey has no report: its launcher names the stop."""
    if report is not None and report.get("release") != tag:
        raise ValueError("task-budget observation release does not match signed release")
    observations = {row["id"]: row for row in report["cases"]} if report else {}
    stop = stop_of(folder, report)
    # Exit 77 means the environment cannot run the suite.
    undecided = "blocked" if read(folder / "launcher.json").get("command_exit") == 77 else "inconclusive"
    cases = []
    for observed_id, (case_id, title) in CASES.items():
        observation = observations.get(observed_id)
        status = observation["status"] if observation else undecided
        cases.append({
            "id": case_id, "title": title, "status": status,
            **({"actual": describe(observation or stop, observed_id, stop)} if status in {"inconclusive", "blocked"} else {}),
            "steps": [{
                "id": observed_id, "status": status, "evidence": "observations.json",
                "actual": observation or stop,
            }],
        })
    return {"release": tag, "cases": cases}


if __name__ == "__main__":
    path = Path(sys.argv[1])
    observed = json.loads(path.read_text()) if path.exists() else None
    print(json.dumps(receipt(observed, sys.argv[2], path.parent), indent=2))
