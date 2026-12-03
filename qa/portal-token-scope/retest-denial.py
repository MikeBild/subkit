#!/usr/bin/env python3
"""Targeted fresh-data retest for a portal-token denial audit reason."""

import hashlib
import json
import os
import time
import urllib.parse
import uuid
from pathlib import Path

import journey

DEVIATION_ID = "portal-denial-audit-reason-missing"
OUTPUT = Path(os.environ["QA_OUTPUT"])
OUTPUT.mkdir(parents=True, exist_ok=True)
STARTED = journey.utcnow()
START_MONO = time.monotonic()


def main():
    marker = uuid.uuid4().hex
    allowed = journey.create_workflow("portal-retest-allowed-" + marker[:12], "Portal retest allowed " + marker[:8])
    blocked = journey.create_workflow("portal-retest-blocked-" + marker[:12], "Portal retest blocked " + marker[:8])
    issued = journey.issue_token([allowed])

    control_status, control_body, _ = journey.run_workflow(issued["token"], allowed, "control-" + marker)
    control_id = control_body.get("execution_id")
    control_read_ok, control_read = journey.read_output(control_id, "control-" + marker) if control_id else (False, {})

    denied_status, denied_body, _ = journey.run_workflow(issued["token"], blocked, "deny-" + marker)
    query = urllib.parse.urlencode(
        {
            "action": "policy.denied",
            "resource_type": "workflow",
            "resource_id": blocked,
            "result": "denied",
            "access_type": "portal_token",
            "limit": 20,
        }
    )
    row = None
    audit_status = None
    for _ in range(40):
        audit_status, data, _ = journey.request("/v1/audit-log?" + query)
        row = next((item for item in data.get("items", []) if item.get("resource_id") == blocked), None)
        if row is not None:
            break
        time.sleep(0.25)
    list_status, executions, _ = journey.request(
        "/v1/executions?" + urllib.parse.urlencode({"workflow_id": blocked, "limit": 50})
    )
    same = (
        denied_status == 403
        and denied_body.get("code") == "forbidden"
        and audit_status == 200
        and row is not None
        and row.get("access_type") == "portal_token"
        and row.get("reason") is None
        and list_status == 200
        and executions.get("items") == []
        and control_status == 200
        and control_body.get("status") == "succeeded"
        and control_read_ok
    )
    expected_now = row is not None and row.get("reason") == "workflow_not_in_allowlist"
    status = "different" if expected_now else "same" if same else "inconclusive"

    time.sleep(0.5)
    rows = []
    for raw in Path(os.environ["QA_ENGINE_LOG"]).read_text(errors="replace").splitlines():
        try:
            item = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if item.get("ts", "") >= STARTED and (
            item.get("action") == "request.telemetry" or item.get("trace_id") == denied_body.get("trace_id")
        ):
            rows.append(item)
    routes = {(item.get("method"), item.get("path"), item.get("status_code")) for item in rows if item.get("action") == "request.telemetry"}
    route_proof = ("POST", "/v1/executions", 200) in routes and ("POST", "/v1/executions", 403) in routes and ("GET", "/v1/audit-log", 200) in routes
    # The request telemetry proves the signed runtime routes and statuses. The
    # control execution ID is proven separately by the successful admin
    # execution/step readback because HTTP telemetry intentionally omits it.
    if not route_proof:
        status = "inconclusive"
    (OUTPUT / "runtime.jsonl").write_text("\n".join(json.dumps(item, separators=(",", ":")) for item in rows) + "\n")

    runner_seconds = round(time.monotonic() - START_MONO, 3)
    result = {
        "release": journey.RELEASE,
        "product_commit": journey.PRODUCT_COMMIT,
        "started": STARTED,
        "finished": journey.utcnow(),
        "runner_seconds": runner_seconds,
        "deviation_id": DEVIATION_ID,
        "retest_status": status,
        "goal_id": journey.DENIED,
        "expected": "The independently readable policy.denied audit row retains reason workflow_not_in_allowlist.",
        "actual": {
            "denied_http": denied_status,
            "denied_code": denied_body.get("code"),
            "trace_id": denied_body.get("trace_id"),
            "audit_http": audit_status,
            "audit_id": None if row is None else row.get("id"),
            "audit_access_type": None if row is None else row.get("access_type"),
            "audit_reason": None if row is None else row.get("reason"),
            "blocked_execution_count": len(executions.get("items", [])) if list_status == 200 else None,
            "positive_control": {"http": control_status, "readback": control_read},
            "runtime_route_proof": route_proof,
        },
    }
    (OUTPUT / "retest.json").write_text(json.dumps(result, indent=2) + "\n")
    # A retest never creates another unique journey. The original execution
    # attempt owns the deduplicated goal ID.
    new_ids = []
    (OUTPUT / "journey-metrics-v1.json").write_text(
        json.dumps({"release": journey.RELEASE, "runner_seconds": runner_seconds, "new_goal_ids": new_ids, "retests": [{"id": DEVIATION_ID, "status": status}]}, indent=2) + "\n"
    )
    (OUTPUT / "harness-sha256.txt").write_text(hashlib.sha256(Path(__file__).read_bytes()).hexdigest() + "  qa/portal-token-scope/retest-denial.py\n")
    print(json.dumps({"retest_status": status, "audit_reason": None if row is None else row.get("reason"), "runner_seconds": runner_seconds}))
    return 0 if status == "different" else 1


if __name__ == "__main__":
    raise SystemExit(main())
