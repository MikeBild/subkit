"""Write the canonical receipt using measured values from the task browser harness."""
import json
from pathlib import Path
import sys

CASES = {
    "plan": ("task-planner-save-revised-completion-criterion", ("initial", "save", "final")),
    "cancel-edit": ("task-planner-discard-unsaved-edit", ("before", "after", "writes")),
    "review": ("task-human-review-confirm-result", ("detail", "output", "bearerCompletion", "complete", "final", "visibleHistory", "audit")),
    "retry": ("task-operator-abort-and-restart", ("firstStart", "stop", "secondStart", "history")),
    "rework": ("task-reviewer-return-result-and-reopen-revision", ("original", "reject", "revised", "audit", "unintendedExecutions")),
    "withdraw": ("task-owner-withdraw-live-task-retain-history", ("delete", "persisted", "audit")),
}

def build(observations, signoffs, tag):
    criteria = {row["id"]: row for row in signoffs["qa_owned_reviewed_cases"] if row["release_tag"] == tag}
    rows = observations.get("cases", [])
    by_id = {row["id"]: row for row in rows}
    if len(rows) != len(by_id) or set(by_id) - CASES.keys():
        raise ValueError("Unexpected or duplicate task observations")
    cases = []
    for short_id, (case_id, fields) in CASES.items():
        row = by_id.get(short_id, {})
        status = row.get("status", "blocked")
        actual = {key: row[key] for key in fields if key in row}
        missing = [key for key in fields if key not in actual or actual[key] is None]
        if status == "passed" and (missing or row.get("error")):
            status = "inconclusive"
            actual["missing_readback"] = missing
        if row.get("error"):
            actual["diagnostic"] = row["error"]
        if not row:
            actual["diagnostic"] = "Browser harness did not record this case"
        signoff = criteria[case_id]
        cases.append(dict(id=case_id, status=status, steps=[dict(
            id="persisted-readback", action=signoff["action"], expected=signoff["expected"],
            actual=actual, status=status, evidence="observations.json",
        )]))
    return dict(schema_version=1, release=tag, cases=cases)

if __name__ == "__main__":
    source, destination, tag, signoffs = sys.argv[1:]
    report = build(json.loads(Path(source).read_text()), json.loads(Path(signoffs).read_text()), tag)
    Path(destination).write_text(json.dumps(report, indent=2) + "\n")
