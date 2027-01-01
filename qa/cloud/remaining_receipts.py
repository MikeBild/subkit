"""Project exact assertions from the signed workflow and provider probes."""


def observed(suite, report):
    def receipt(id_, status, evidence):
        return dict(id=id_, status=status, observation=evidence)

    def result(id_, measured, passed=False, failed=False):
        return receipt(id_, "failed" if failed else "passed" if passed else "inconclusive", measured)

    if suite == "source-pagination":
        attempts = report["attempts"]
        boundary = next((row for row in attempts if row["server_total"] == 2000), {})
        expanded = [row for row in attempts if row["server_total"] == 2001]
        complete = len(expanded) == 2 and boundary.get("searches", {}).get("BoundarySource2000", {}).get("visible")
        complete = complete and all(row["direct_page_2000"]["names"] == ["BoundarySource2001"]
                                    and row["searches"]["BoundarySource2000"]["visible"] for row in expanded)
        # A notice about the limit does not find the source: without paging it stays out of reach.
        failed = complete and all(not row["searches"]["BoundarySource2001"]["visible"]
                                  and not row["pagination_controls"] for row in expanded)
        passed = complete and all(row["searches"]["BoundarySource2001"]["visible"] for row in expanded)
        return [result("source-2001-independent-page-and-cockpit", attempts, passed, failed)]
    if suite == "held-airtable-graph":
        rows = {row["id"]: row for row in report["cases"]}
        held, approved = (rows.get(name, {}) for name in ("held-twin-write", "approved-twin-write"))
        completed = held.get("cockpit", {}).get("graph_completed_steps")
        supported = all(row.get("status") == "passed_control" for row in (held, approved))
        supported &= approved.get("cockpit", {}).get("graph_completed_steps") == 3
        return [result("held-twin-write", rows, supported and completed == 0, supported and completed == 3)]
    if suite == "cockpit-reconnect":
        data = report.get("recovery", {})
        route = data.get("route")
        return [result("connector-reconnect-route", data, data.get("correctRoute") is True,
                       route in {"/cockpit/chat", "/cockpit/chat/new"} and data.get("correctRoute") is False)]
    if suite == "connector-maintenance":
        return [result(row["label"], row,
                       row.get("outcome", {}).get("name_only_rename_persisted") is True,
                       row.get("outcome", {}).get("verdict") == "confirmed-defect")
                for row in report["observations"] if row["label"] == "cockpit-http-rename-regression"]
    if suite == "intake-original":
        for case in report.get("cases", []):
            for step in case.get("steps", []):
                if step["name"] == "separate member reads item and original download":
                    evidence = step["filesEvidence"]
                    direct, listed = evidence["direct"], evidence["listedResult"]
                    valid = listed.get("hash") == step["expectedSha256"] and listed["status"] == 200
                    return [result("attachment-id-original-readback", step,
                                   valid and direct.get("hash") == listed.get("hash"),
                                   valid and direct["status"] == 400 and evidence["providedId"] != evidence["listedId"])]
        return []
    cases = {row["id"]: row for row in report.get("directControls", [])}
    result_rows = []
    for id_, kind in (("approved-count-vs-oracle", "count"), ("approved-recent-vs-oracle", "recent")):
        names = ("count-events-shipped", "count-events-configured", "count-empty_events-shipped",
                 "count-empty_events-configured") if kind == "count" else ("recent-shipped", "recent-configured")
        matched = [cases[name] for name in names if name in cases]
        expected_count = 4 if kind == "count" else 2
        approved = len(matched) == expected_count and all(
            row.get("decisionStatus") == 200 and row.get("liveRun", {}).get("outcome", {}).get("kind") == "succeeded"
            and row.get(kind, {}).get("observed") is not None for row in matched)
        shipped = [row["businessStatus"] for row in matched if row["id"].endswith("-shipped") and "businessStatus" in row]
        controls = [row["businessStatus"] for row in matched if row["id"].endswith("-configured") and "businessStatus" in row]
        complete = approved and len(shipped) == len(controls) == expected_count // 2
        result_rows.append(result(id_, matched, complete and set(shipped) == {"passed"},
                                  complete and set(shipped) == {"failed"} and set(controls) == {"passed"}))
    return result_rows
