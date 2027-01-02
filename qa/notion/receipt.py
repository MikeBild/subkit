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
goals_without_shipped_run = []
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
    elif state == "failed" and observed.get("product_discrepancy"):
        status = step_status = "failed"
        actual["product_discrepancy"] = observed["product_discrepancy"]
    elif state == "needs_review":
        status = step_status = "blocked"
        actual["harness_diagnostic"] = observed.get("diagnostic", "journey did not reach a conclusive configured readback")
    else:
        raise SystemExit(f"unknown or unproven configured status for {raw_id}: {state!r}")
    shipped = [row for row in actual["shipped_provider_outcome"] if isinstance(row, dict)]
    stock_outcomes += [{"source_goal": raw_id, **row} for row in shipped]
    if not shipped:
        goals_without_shipped_run.append(raw_id)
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

# The untouched recipes fail the contract when the approval was rejected, a run did not reach its
# outcome or sent nothing. They pass only when every goal ran its untouched recipe and at least one
# run used a bounded approval. A goal's deliberate invalid edit counts as met once Notion rejected it.
def contract_met(row):
    statuses = row.get("provider_status") or []
    if row.get("expected_rejection"):
        return 400 in statuses
    return row.get("outcome") == "succeeded" and bool(statuses) and all(200 <= code < 300 for code in statuses)


unproven = [row for row in stock_outcomes if row.get("approval_path_error")]
broken = [row for row in stock_outcomes if not contract_met(row) and row not in unproven]
approval_rejections = [
    event for event in report.get("http", [])
    if isinstance(event, dict) and event.get("variant") == "shipped"
    and isinstance(event.get("status"), int) and event["status"] >= 400
]
bounded = [row for row in stock_outcomes if row.get("approval") == "grant" and contract_met(row)]
stock_actual = {
    "shipped_execution_outcomes": stock_outcomes,
    "approval_rejections": approval_rejections,
    "configured_controls": [case["id"] for case in cases if case["status"] == "passed"],
}
if broken or approval_rejections:
    stock_status = "failed"
elif bounded and not unproven and not goals_without_shipped_run:
    stock_status = "passed"
else:
    stock_status = "blocked"
    stock_actual["reason"] = (
        "no untouched recipe run was observed for: " + ", ".join(goals_without_shipped_run)
        if goals_without_shipped_run else
        "; ".join(f"{row.get('recipe')}: {row['approval_path_error']}" for row in unproven)
        if unproven else "no untouched recipe run used a bounded approval"
    )
cases.append({
    "id": STOCK_ID,
    "status": stock_status,
    "steps": [{
        "id": "untouched-published-recipe-contract",
        "action": "Approve and execute an unedited published Notion recipe, then inspect its Cockpit and provider receipt.",
        "expected": "The unedited published recipe receives bounded approval and makes its configured Notion request.",
        "actual": stock_actual,
        "status": stock_status,
        "evidence": "observations.json",
    }],
})
if len(cases) != 6 or len({case["id"] for case in cases}) != len(cases):
    raise SystemExit("the Notion suite must contain five configured goals and one stock contract goal")
json.dump({"release": release_tag, "cases": cases}, sys.stdout, indent=2)
sys.stdout.write("\n")
