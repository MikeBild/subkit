#!/usr/bin/env python3
"""Black-box portal-token scope, denial, and revocation journeys."""

from __future__ import annotations

import hashlib
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
PIN = __import__("json").loads((__import__("pathlib").Path(__file__).resolve().parents[2] / "qa/coverage/release-pin.json").read_text())


RELEASE = PIN["tag"]
PRODUCT_COMMIT = PIN["commit"]
ALLOWED = "portal-user-runs-only-allowed-workflow"
DENIED = "portal-user-denied-unlisted-workflow-with-audit"
REVOKED = "portal-admin-revokes-token-before-another-run"


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


BASE = os.environ["QA_BASE"].rstrip("/")
ADMIN_KEY = os.environ["QA_API_KEY"].strip()
USER_ID = os.environ["QA_USER_ID"].strip()
OUTPUT = Path(os.environ["QA_OUTPUT"])
ENGINE_LOG = Path(os.environ["QA_ENGINE_LOG"])
SETUP_SECONDS = float(os.environ.get("QA_SETUP_SECONDS", "0"))
OUTPUT.mkdir(parents=True, exist_ok=True)
STARTED = utcnow()
START_MONO = time.monotonic()


def request(path: str, method: str = "GET", body=None, token: str | None = None):
    payload = None if body is None else json.dumps(body).encode()
    headers = {"content-type": "application/json", "authorization": "Bearer " + (token or ADMIN_KEY)}
    req = urllib.request.Request(BASE + path, data=payload, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            raw = response.read()
            return response.status, json.loads(raw or b"{}"), dict(response.headers)
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            data = json.loads(raw or b"{}")
        except json.JSONDecodeError:
            data = {"body": raw.decode(errors="replace")[:500]}
        return error.code, data, dict(error.headers)


def create_workflow(slug: str, name: str):
    status, data, _ = request(
        "/v1/workflows",
        "POST",
        {
            "name": name,
            "slug": slug,
            "steps": [
                {
                    "id": "portal-shape",
                    "kind": "transform",
                    "language": "javascript",
                    "expression": 'return {marker: input.input.marker, channel: "portal"};',
                }
            ],
        },
    )
    if status != 201 or not data.get("id"):
        raise AssertionError(f"workflow create HTTP {status}: {data}")
    return data["id"]


def issue_token(allowed_workflows: list[str]):
    status, data, _ = request(
        "/v1/identity/portal-tokens",
        "POST",
        {"user_id": USER_ID, "allowed_workflows": allowed_workflows, "ttl_minutes": 30},
    )
    if status != 201 or not data.get("plaintext_token") or not data.get("id"):
        raise AssertionError(f"portal token issue HTTP {status}: {data}")
    return {"id": data["id"], "token": data["plaintext_token"]}


def run_workflow(token: str, workflow_id: str, marker: str):
    return request(
        "/v1/executions",
        "POST",
        {"source": "saved", "workflow_id": workflow_id, "input": {"marker": marker}},
        token,
    )


def read_output(execution_id: str, marker: str):
    status, execution, _ = request("/v1/executions/" + execution_id)
    step_status, steps, _ = request("/v1/executions/" + execution_id + "/steps")
    row = next((item for item in steps.get("items", []) if item.get("step_key") == "portal-shape"), None)
    output = None if row is None else row.get("output_preview")
    ok = status == 200 and step_status == 200 and execution.get("status") == "succeeded" and output == {
        "marker": marker,
        "channel": "portal",
    }
    return ok, {"execution_http": status, "steps_http": step_status, "status": execution.get("status"), "output": output}


def poll_audit(workflow_id: str):
    query = urllib.parse.urlencode(
        {
            "action": "policy.denied",
            "resource_type": "workflow",
            "resource_id": workflow_id,
            "result": "denied",
            "access_type": "portal_token",
            "limit": 20,
        }
    )
    last = []
    for _ in range(40):
        status, data, _ = request("/v1/audit-log?" + query)
        last = data.get("items", []) if status == 200 else []
        exact = next((row for row in last if row.get("reason") == "workflow_not_in_allowlist"), None)
        if exact is not None:
            return status, exact
        time.sleep(0.25)
    return status, None


def log_rows():
    rows = []
    if ENGINE_LOG.exists():
        for raw in ENGINE_LOG.read_text(errors="replace").splitlines():
            try:
                row = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if row.get("ts", "") >= STARTED:
                rows.append(row)
    return rows


def assert_log_proof(execution_ids: list[str]):
    time.sleep(0.5)
    rows = log_rows()
    telemetry = {(row.get("method"), row.get("path"), row.get("status_code")) for row in rows if row.get("action") == "request.telemetry"}
    expected = {
        ("POST", "/v1/executions", 200),
        ("POST", "/v1/executions", 403),
        ("POST", "/v1/executions", 401),
        ("GET", "/v1/audit-log", 200),
    }
    missing = [item for item in expected if item not in telemetry]
    delete_seen = any(
        method == "DELETE" and str(path).startswith("/v1/identity/portal-tokens/") and status == 204
        for method, path, status in telemetry
    )
    if not delete_seen:
        missing.append(("DELETE", "/v1/identity/portal-tokens/{id}", 204))
    text = "\n".join(json.dumps(row, sort_keys=True) for row in rows)
    missing_ids = [item for item in execution_ids if item not in text]
    if missing or missing_ids:
        raise AssertionError(f"runtime proof missing routes={missing} execution_ids={missing_ids}")
    keep = []
    for row in rows:
        if row.get("action") == "request.telemetry" or any(item in json.dumps(row) for item in execution_ids):
            for field in ("authorization", "cookie", "token", "secret"):
                row.pop(field, None)
            keep.append(row)
    (OUTPUT / "runtime.jsonl").write_text("\n".join(json.dumps(row, separators=(",", ":")) for row in keep) + "\n")
    return {"route_status_pairs": len(telemetry), "execution_ids_seen": execution_ids}


def main() -> int:
    marker = uuid.uuid4().hex
    allowed_workflow = create_workflow("portal-allowed-" + marker[:12], "Portal allowed " + marker[:8])
    blocked_workflow = create_workflow("portal-blocked-" + marker[:12], "Portal blocked " + marker[:8])
    primary = issue_token([allowed_workflow])
    control = issue_token([allowed_workflow])
    cases = []
    execution_ids: list[str] = []

    status, body, _ = run_workflow(primary["token"], allowed_workflow, "allow-" + marker)
    execution_id = body.get("execution_id")
    if execution_id:
        execution_ids.append(execution_id)
    allowed_ok = status == 200 and body.get("status") == "succeeded" and bool(execution_id)
    readback_ok, readback = read_output(execution_id, "allow-" + marker) if execution_id else (False, {})
    cases.append(
        {
            "id": ALLOWED,
            "status": "passed" if allowed_ok and readback_ok else "failed",
            "expected": "The portal token runs its allowlisted workflow and the administrator reopens the exact persisted output.",
            "actual": {"portal_http": status, "portal_status": body.get("status"), "independent_admin_readback": readback},
        }
    )

    denied_status, denied_body, _ = run_workflow(primary["token"], blocked_workflow, "deny-" + marker)
    audit_status, audit = poll_audit(blocked_workflow)
    list_status, blocked_runs, _ = request("/v1/executions?" + urllib.parse.urlencode({"workflow_id": blocked_workflow, "limit": 50}))
    no_effect = list_status == 200 and blocked_runs.get("items") == []
    denied_ok = (
        denied_status == 403
        and denied_body.get("code") == "forbidden"
        and audit_status == 200
        and audit is not None
        and no_effect
    )
    cases.append(
        {
            "id": DENIED,
            "status": "passed" if denied_ok else "failed",
            "expected": "A portal token cannot run an unlisted workflow; the refusal is audited and creates no execution.",
            "actual": {
                "portal_http": denied_status,
                "code": denied_body.get("code"),
                "trace_id": denied_body.get("trace_id"),
                "audit_http": audit_status,
                "audit_reason": None if audit is None else audit.get("reason"),
                "audit_id": None if audit is None else audit.get("id"),
                "independent_execution_count": len(blocked_runs.get("items", [])) if list_status == 200 else None,
            },
        }
    )

    revoke_status, _, _ = request("/v1/identity/portal-tokens/" + primary["id"], "DELETE")
    tokens_status, tokens, _ = request("/v1/identity/portal-tokens")
    revoked_row = next((row for row in tokens.get("items", []) if row.get("id") == primary["id"]), None)
    rejected_status, rejected_body, _ = run_workflow(primary["token"], allowed_workflow, "revoked-" + marker)
    control_status, control_body, _ = run_workflow(control["token"], allowed_workflow, "control-" + marker)
    control_id = control_body.get("execution_id")
    if control_id:
        execution_ids.append(control_id)
    control_read_ok, control_read = read_output(control_id, "control-" + marker) if control_id else (False, {})
    revoke_ok = (
        revoke_status == 204
        and tokens_status == 200
        and revoked_row is not None
        and revoked_row.get("revoked_at") is not None
        and rejected_status == 401
        and control_status == 200
        and control_body.get("status") == "succeeded"
        and control_read_ok
    )
    cases.append(
        {
            "id": REVOKED,
            "status": "passed" if revoke_ok else "failed",
            "expected": "The revoked token is rejected while a separate current token still runs the same workflow.",
            "actual": {
                "delete_http": revoke_status,
                "revoked_at_present": revoked_row is not None and revoked_row.get("revoked_at") is not None,
                "revoked_attempt_http": rejected_status,
                "revoked_code": rejected_body.get("code"),
                "control_http": control_status,
                "control_status": control_body.get("status"),
                "control_admin_readback": control_read,
            },
        }
    )

    log_proof = assert_log_proof(execution_ids)
    runner_seconds = round(SETUP_SECONDS + time.monotonic() - START_MONO, 3)
    finished = utcnow()
    report = {
        "schema_version": 1,
        "release": RELEASE,
        "product_commit": PRODUCT_COMMIT,
        "started": STARTED,
        "finished": finished,
        "runner_seconds": runner_seconds,
        "setup_seconds": SETUP_SECONDS,
        "fixture": "isolated synthetic transform workflows and short-lived portal tokens",
        "cases": cases,
        "runtime_proof": log_proof,
    }
    (OUTPUT / "result.json").write_text(json.dumps(report, indent=2) + "\n")
    new_ids = [row["id"] for row in cases if row["status"] in {"passed", "failed"}]
    (OUTPUT / "journey-metrics-v1.json").write_text(
        json.dumps({"release": RELEASE, "runner_seconds": runner_seconds, "new_goal_ids": new_ids, "retests": []}, indent=2) + "\n"
    )
    (OUTPUT / "harness-sha256.txt").write_text(hashlib.sha256(Path(__file__).read_bytes()).hexdigest() + "  qa/portal-token-scope/journey.py\n")
    print(json.dumps({"runner_seconds": runner_seconds, "cases": [{"id": row["id"], "status": row["status"]} for row in cases]}))
    return 0 if all(row["status"] == "passed" for row in cases) else 1


if __name__ == "__main__":
    raise SystemExit(main())
