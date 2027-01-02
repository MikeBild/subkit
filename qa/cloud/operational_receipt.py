"""Emit exact reviewed-case outcomes from the audit and Setup journeys."""
import json
from pathlib import Path
import sys

from suite_ids import AUDIT_INCIDENT_ID, CLI_FILE_IDS, CLI_SUPPORT_IDS, COMMUNICATIONS_IDS, INTAKE_CASE_IDS, KNOWLEDGE_PACKAGE_IDS, QUIET_HOURS_IDS, REGRESSION_SUITES, SETUP_AUDIT_ID, SETUP_CHOICE_ID, SETUP_PERSONAL_ID


def case(id_, assertion, actual, observed, matches):
    status = "inconclusive" if not observed else ("passed" if matches else "failed")
    return {"id": id_, "status": status, "steps": [{
        "id": assertion, "status": status, "actual": actual, "evidence": "journey.json",
    }]}


def receipt(suite, report, tag):
    if report.get("release") != tag:
        raise ValueError("Observation release does not match the signed release")
    if suite == "audit-incident":
        rows = [case(AUDIT_INCIDENT_ID, "mcp-independent-run-readback",
                     {"interruption": report["interruption"], "observations": report.get("observations")}
                     if report.get("interruption") else report.get("observations"),
                     report.get("result") == "passed", True)]
    elif suite == "setup-pair-policy":
        observed = report["observed"]
        choice = observed.get("initialCockpit", {})
        workflow = observed.get("workflow", {})
        events = observed.get("explicit", {}).get("events", [])
        rows = [
            case(SETUP_CHOICE_ID, "two-of-us-visible-with-one-eligible-approver", choice,
                 choice.get("policy", {}).get("eligible_approvers") == 1 and "pairVisible" in choice,
                 choice.get("pairVisible")),
            case(SETUP_PERSONAL_ID, "personal-me-and-second-approval",
                 {"personal": observed.get("personal"), "result": workflow.get("result", {}).get("status")},
                 bool(workflow.get("result")),
                 workflow.get("result", {}).get("status") == "succeeded"
                 and "STOCK-NOTE-READY" in (workflow.get("result", {}).get("result_markdown") or "")),
            case(SETUP_AUDIT_ID, "automatic-and-explicit-policy-audit-source",
                 [{"actor_type": e.get("actor_type"), "source": e.get("metadata", {}).get("source")}
                  for e in events],
                 {e.get("actor_type") for e in events} == {"system", "user"} and len(events) == 2,
                 all(e.get("metadata", {}).get("source") ==
                     {"system": "approver_joined", "user": "policy"}.get(e.get("actor_type"))
                     for e in events)),
        ]
    elif suite == "knowledge-package":
        outcomes = {entry["id"]: entry for entry in report["events"] if entry.get("event") == "goal"}
        rows = [
            case(case_id, observed_id, outcomes.get(observed_id, {}).get("actual"),
                 outcomes.get(observed_id, {}).get("status") in {"passed", "failed"},
                 outcomes.get(observed_id, {}).get("status") == "passed")
            for observed_id, case_id in KNOWLEDGE_PACKAGE_IDS.items()
        ]
    elif suite == "cli-support":
        outcomes = {entry["goal"]: entry for entry in report["goals"]}
        from doctor_observation import baseline_observation
        fallback = baseline_observation(report.get("baseline")) if not outcomes else None
        rows = [
            case(case_id, goal, outcomes.get(goal, fallback),
                 outcomes.get(goal, {}).get("status") in {"passed", "failed"},
                 outcomes.get(goal, {}).get("status") == "passed")
            for goal, case_id in CLI_SUPPORT_IDS.items()
        ]
    elif suite == "quiet-hours":
        outcomes = {entry["id"]: entry for entry in report["cases"]}
        rows = [
            case(case_id, goal, outcomes.get(goal),
                 outcomes.get(goal, {}).get("status") == "passed", True)
            for goal, case_id in QUIET_HOURS_IDS.items()
        ]
        # The same approval must also be present after switching to daily delivery.
        first = "needs-you-visible-outside-saved-working-hours"
        second = "needs-you-retains-identical-item-under-daily-mode"
        row = next(entry for entry in rows if entry["id"] == QUIET_HOURS_IDS[first])
        before = (outcomes.get(first, {}).get("actual") or {}).get("visible_item") or {}
        followup = outcomes.get(second, {})
        after = followup.get("actual") or {}
        observed = bool(before.get("id") and after.get("id"))
        same = (before.get("id") == after.get("id")
                and before.get("reason") == after.get("reason") == "version_awaiting_approval")
        check = case(row["id"], second, followup,
                     observed and followup.get("status") == "passed", same)
        row["steps"].extend(check["steps"])
        if row["status"] == "passed":
            row["status"] = check["status"]
    elif suite == "recipes-communications":
        events = {(entry.get("id"), entry["step"]): entry for entry in report["events"]}
        rows = []
        for goal, case_id in COMMUNICATIONS_IDS.items():
            if goal == "analytics":
                refusal = events.get((goal, "published-install-refusal"))
                rows.append(case(case_id, "stock-install-approval-refusal", refusal,
                                 bool(refusal) and refusal.get("receiverDelta") == 0, False))
                continue
            actual = events.get((goal, "independent-receiver"))
            result = events.get((goal, "case-result"), {})
            rows.append(case(case_id, f"{goal}-receiver-and-execution", actual,
                             bool(actual) and result.get("status") in {"passed", "failed"},
                             result.get("status") == "passed"))
    elif suite == "cli-files-lifecycle":
        native = {entry["id"]: entry["steps"] for entry in report["cases"]}
        rows = []
        for index, case_id in enumerate(CLI_FILE_IDS):
            if index == 0:
                actual = native.get("released-cli-files-lifecycle", [])
                needed = {"upload", "get-metadata", "independent-list", "download-content"}
                observed = needed <= {step["id"] for step in actual}
            else:
                actual = native.get(case_id, [])
                observed = bool(actual)
            matches = all(step["status"] == "passed" for step in actual)
            rows.append(case(case_id, case_id, actual, observed, matches))
    elif suite == "intake-decision-tranche":
        observed = report["cases"]
        outcomes = {row["id"]: row for row in observed}
        if len(outcomes) != len(observed) or outcomes.keys() - INTAKE_CASE_IDS:
            raise ValueError("Intake receipt contains duplicate or non-recurring IDs")
        rows = []
        for case_id in sorted(INTAKE_CASE_IDS):
            outcome = outcomes.get(case_id, {})
            rows.append(case(case_id, case_id, outcome,
                             outcome.get("status") == "passed" and bool(outcome.get("observations")), True))
    else:
        raise ValueError(f"Unknown operational suite {suite}")
    assert {row["id"] for row in rows} == REGRESSION_SUITES[suite]
    for row in rows:
        step = row["steps"][0]
        step["assertion_source"] = f"qa/exploratory/{suite}/journey.mjs"
        if suite == "intake-decision-tranche":
            step.update(evidence="observations.json", assertion_source="qa/intake-decision-tranche/journey.mjs")
        if suite == "cli-files-lifecycle":
            step.update(evidence="native-assertions.json", assertion_source="qa/cli/files-lifecycle.py")
        if suite == "recipes-communications":
            step.update(evidence="cases.jsonl", assertion_source="qa/exploratory/recipes-communications/run.mjs")
        if suite == "quiet-hours":
            for observation in row["steps"]:
                observation.update(evidence="observations.json", assertion_source="qa/quiet-hours/journey.mjs")
        if suite == "cli-support":
            step.update(evidence="support-cases.json", assertion_source="qa/exploratory/cli-support/journey.py")
        if suite == "knowledge-package":
            step.update(evidence="runtime.jsonl", assertion_source="qa/exploratory/package-credential-handoff/knowledge.mjs")
    return {"release": tag, "cases": rows}


if __name__ == "__main__":
    suite, path, tag = sys.argv[1:]
    source = Path(path)
    if suite == "knowledge-package":
        release = json.loads(source.with_name("release.json").read_text())
        report = {"release": release["tag"], "events": [json.loads(line) for line in source.read_text().splitlines()]}
    elif suite == "recipes-communications":
        release = json.loads(source.with_name("release.json").read_text())
        report = {"release": release["tag"], "events": [json.loads(line) for line in source.read_text().splitlines()]}
    else:
        report = json.loads(source.read_text())
    print(json.dumps(receipt(suite, report, tag), indent=2))
