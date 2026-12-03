#!/usr/bin/env python3
"""Normalize Notion observations while separating configured journeys from the shipped contract."""
import json
import sys
from pathlib import Path

CONFIGURED_IDS = {
    "locate-exact-database": "notion-editor-configured-find-exact-database",
    "query-ready-editorial-rows": "notion-editor-configured-filter-ready-business-rows",
    "create-and-reopen-page": "notion-editor-configured-create-and-reopen-page",
    "reject-edit-and-recover-with-sibling-preserved": "notion-editor-configured-reject-and-recover-edit",
    "reopen-children-in-provider-order": "notion-editor-configured-read-children-in-provider-order",
}
STOCK_ID = "notion-editor-approve-unedited-published-recipe"

if len(sys.argv) != 3:
    raise SystemExit("usage: receipt.py OBSERVATIONS.json RELEASE_TAG")

report = json.loads(Path(sys.argv[1]).read_text())
release_tag = sys.argv[2]
if report.get("release") != release_tag or not isinstance(report.get("cases"), list):
    raise SystemExit("observations do not match the resolved release")

cases = []
stock_outcomes = []
for observed in report["cases"]:
    raw_id = observed.get("id")
    case_id = CONFIGURED_IDS.get(raw_id)
    expected = observed.get("expected")
    state = observed.get("status")
    if not case_id or not isinstance(expected, str):
        raise SystemExit("observation is not one of the five signed configured goals")
    configured = observed.get("actual")
    actual = {
        "configured_readback": configured,
        "shipped_provider_outcome": observed.get("shipped_provider_outcome", []),
    }
    # An explicit configuration is the published scope of these five goals. The
    # separate stock case below reports any untouched-recipe regression.
    if state in {"passed", "passed_with_explicit_configuration"} and configured:
        status = step_status = "passed"
    elif state == "needs_review":
        status = step_status = "blocked"
        actual["harness_diagnostic"] = observed.get("diagnostic", "journey did not reach a conclusive configured readback")
    else:
        raise SystemExit(f"unknown or unproven configured status for {raw_id}: {state!r}")
    for outcome in actual["shipped_provider_outcome"]:
        if isinstance(outcome, dict) and outcome.get("outcome") not in (None, "succeeded"):
            stock_outcomes.append({"source_goal": raw_id, **outcome})
    cases.append({
        "id": case_id,
        "status": status,
        "steps": [{
            "id": "configured-recipe-readback",
            "action": "Run the explicitly configured Notion recipe and independently read back the simulated provider outcome.",
            "expected": expected,
            "actual": actual,
            "status": step_status,
            "evidence": "observations.json",
        }],
    })

# Only a real shipped execution outcome or a recorded Cockpit rejection turns the
# untouched published-recipe contract red. Missing proof is deliberately blocked.
cockpit_rejections = [
    event for event in report.get("http", [])
    if isinstance(event, dict) and event.get("surface") == "cockpit"
    and event.get("variant") == "shipped"
    and isinstance(event.get("status"), int) and event["status"] >= 400
]
stock_actual = {
    "shipped_execution_outcomes": stock_outcomes,
    "cockpit_rejections": cockpit_rejections,
    "configured_controls": [case["id"] for case in cases if case["status"] == "passed"],
}
if stock_outcomes or cockpit_rejections:
    stock_status = "failed"
    stock_step_status = "failed"
    stock_actual["known_product_issue"] = "https://github.com/MikeBild/subkit/issues/537"
else:
    stock_status = "blocked"
    stock_step_status = "blocked"
    stock_actual["reason"] = "no conclusive untouched published-recipe rejection or execution failure was recorded"
cases.append({
    "id": STOCK_ID,
    "status": stock_status,
    "steps": [{
        "id": "untouched-published-recipe-contract",
        "action": "Approve and execute an unedited published Notion recipe, then inspect its Cockpit and provider receipt.",
        "expected": "The unedited published recipe receives bounded approval and makes its configured Notion request.",
        "actual": stock_actual,
        "status": stock_step_status,
        "evidence": "observations.json",
    }],
})
if len(cases) != 6 or len({case["id"] for case in cases}) != len(cases):
    raise SystemExit("the Notion suite must contain five configured goals and one stock contract goal")
json.dump({"release": release_tag, "cases": cases}, sys.stdout, indent=2)
sys.stdout.write("\n")
