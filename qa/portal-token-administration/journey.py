#!/usr/bin/env python3
"""Black-box portal-token administration boundary journey."""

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
GOAL = "portal-enduser-cannot-administer-portal-tokens"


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
    headers = {"authorization": "Bearer " + (token or ADMIN_KEY)}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["content-type"] = "application/json"
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            raw = response.read()
            return response.status, json.loads(raw) if raw else {}, dict(response.headers)
    except urllib.error.HTTPError as error:
        raw = error.read()
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {"raw": raw.decode(errors="replace")}
        return error.code, parsed, dict(error.headers)


def create_workflow(marker: str) -> str:
    status, body, _ = request(
        "/v1/workflows",
        "POST",
        {
            "name": "Portal administration control " + marker[:8],
            "slug": "portal-admin-control-" + marker[:12],
            "description": "Synthetic portal administration boundary control",
            "steps": [
                {
                    "id": "return",
                    "kind": "transform",
                    "language": "javascript",
                    "expression": "return { marker: input.input.marker, channel: 'portal' };",
                }
            ],
        },
    )
    if status != 201:
        raise RuntimeError("workflow create failed: " + json.dumps({"status": status, "body": body}))
    return body["id"]


def issue_token(workflow_id: str, token: str | None = None):
    return request(
        "/v1/identity/portal-tokens",
        "POST",
        {"user_id": USER_ID, "allowed_workflows": [workflow_id], "ttl_minutes": 30},
        token,
    )


def list_tokens(token: str | None = None):
    return request("/v1/identity/portal-tokens", token=token)


def run_control(token: str, workflow_id: str, marker: str):
    status, body, _ = request(
        "/v1/executions",
        "POST",
        {"source": "saved", "workflow_id": workflow_id, "input": {"marker": marker}},
        token,
    )
    execution_id = body.get("execution_id")
    if status != 200 or not execution_id:
        return False, {"portal_http": status, "body": body}
    execution_status, execution, _ = request("/v1/executions/" + execution_id)
    steps_status, steps, _ = request("/v1/executions/" + execution_id + "/steps")
    rows = steps.get("items", steps if isinstance(steps, list) else [])
    output = rows[-1].get("output_preview") if rows else None
    ok = (
        execution_status == 200
        and steps_status == 200
        and execution.get("status") == "succeeded"
        and output == {"marker": marker, "channel": "portal"}
    )
    return ok, {
        "portal_http": status,
        "execution_id": execution_id,
        "execution_http": execution_status,
        "steps_http": steps_status,
        "status": execution.get("status"),
        "output": output,
    }


def runtime_rows():
    time.sleep(0.5)
    rows = []
    for raw in ENGINE_LOG.read_text(errors="replace").splitlines():
        try:
            row = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if row.get("ts", "") >= STARTED and (
            row.get("action") == "request.telemetry"
            or row.get("module") in {"auth", "rbac", "audit"}
            or row.get("execution_id")
        ):
            rows.append(row)
    return rows


def main() -> int:
    marker = uuid.uuid4().hex
    workflow_id = create_workflow(marker)
    issue_status, issued, _ = issue_token(workflow_id)
    portal_token = issued.get("plaintext_token", "")
    portal_id = issued.get("id")

    before_status, before, _ = list_tokens()
    before_items = before.get("items", [])
    before_ids = sorted(item.get("id") for item in before_items)

    list_status, list_body, _ = list_tokens(portal_token)
    mint_status, mint_body, _ = issue_token(workflow_id, portal_token)
    delete_status, delete_body, _ = request(
        "/v1/identity/portal-tokens/" + str(portal_id), "DELETE", token=portal_token
    )

    after_status, after, _ = list_tokens()
    after_items = after.get("items", [])
    after_ids = sorted(item.get("id") for item in after_items)
    original = next((item for item in after_items if item.get("id") == portal_id), None)

    control_issue_status, control_issued, _ = issue_token(workflow_id)
    control_id = control_issued.get("id")
    control_list_status, control_list, _ = list_tokens()
    control_present = any(item.get("id") == control_id for item in control_list.get("items", []))
    control_delete_status, _, _ = request(
        "/v1/identity/portal-tokens/" + str(control_id), "DELETE"
    )
    final_list_status, final_list, _ = list_tokens()
    control_row = next(
        (item for item in final_list.get("items", []) if item.get("id") == control_id), None
    )
    control_revoked = bool(control_row and control_row.get("revoked_at"))

    run_ok, run_readback = run_control(portal_token, workflow_id, "active-" + marker)

    forbidden = []
    for operation, status, body in (
        ("list", list_status, list_body),
        ("issue", mint_status, mint_body),
        ("revoke", delete_status, delete_body),
    ):
        forbidden.append(
            {
                "operation": operation,
                "http": status,
                "code": body.get("code"),
                "trace_id": body.get("trace_id"),
            }
        )

    functional_ok = (
        issue_status == 201
        and before_status == 200
        and portal_id in before_ids
        and all(item["http"] == 403 and item["code"] == "forbidden" and item["trace_id"] for item in forbidden)
        and after_status == 200
        and after_ids == before_ids
        and original is not None
        and original.get("revoked_at") is None
        and control_issue_status == 201
        and control_list_status == 200
        and control_present
        and control_delete_status == 204
        and final_list_status == 200
        and control_revoked
        and run_ok
    )

    rows = runtime_rows()
    routes = {
        (row.get("method"), row.get("path"), row.get("status_code"))
        for row in rows
        if row.get("action") == "request.telemetry"
    }
    required_routes = {
        ("POST", "/v1/workflows", 201),
        ("GET", "/v1/identity/portal-tokens", 200),
        ("GET", "/v1/identity/portal-tokens", 403),
        ("POST", "/v1/identity/portal-tokens", 201),
        ("POST", "/v1/identity/portal-tokens", 403),
        ("DELETE", "/v1/identity/portal-tokens/:id", 204),
        ("DELETE", "/v1/identity/portal-tokens/:id", 403),
        ("POST", "/v1/executions", 200),
        ("GET", "/v1/executions/:id", 200),
        ("GET", "/v1/executions/:id/steps", 200),
    }
    runtime_ok = required_routes.issubset(routes)
    execution_id = run_readback.get("execution_id")
    execution_identity_proof = bool(
        execution_id and any(execution_id in json.dumps(row) for row in rows)
    )
    runtime_ok = runtime_ok and execution_identity_proof

    verdict = "passed" if functional_ok and runtime_ok else "failed"
    runner_seconds = round(SETUP_SECONDS + (time.monotonic() - START_MONO), 3)
    result = {
        "schema_version": 1,
        "release": RELEASE,
        "product_commit": PRODUCT_COMMIT,
        "started": STARTED,
        "finished": utcnow(),
        "runner_seconds": runner_seconds,
        "setup_seconds": SETUP_SECONDS,
        "goal": {
            "id": GOAL,
            "status": verdict,
            "expected": "A short-lived enduser portal token cannot list, issue, or revoke portal tokens; administrator readback shows no unauthorized mutation.",
            "actual": {
                "portal_operations": forbidden,
                "admin_inventory_unchanged": after_ids == before_ids,
                "original_token_still_active": bool(original and original.get("revoked_at") is None),
                "admin_positive_control": {
                    "issue_http": control_issue_status,
                    "listed": control_present,
                    "revoke_http": control_delete_status,
                    "revoked_at_present": control_revoked,
                },
                "portal_positive_control": run_readback,
            },
        },
        "runtime_proof": {
            "passed": runtime_ok,
            "required_route_status_pairs": len(required_routes),
            "observed_route_status_pairs": len(routes),
            "execution_id": execution_id,
        },
    }
    (OUTPUT / "result.json").write_text(json.dumps(result, indent=2) + "\n")
    (OUTPUT / "runtime.jsonl").write_text(
        "\n".join(json.dumps(row, separators=(",", ":")) for row in rows) + "\n"
    )
    (OUTPUT / "journey-metrics-v1.json").write_text(
        json.dumps(
            {
                "release": RELEASE,
                "runner_seconds": runner_seconds,
                "new_goal_ids": [GOAL],
                "retests": [],
            },
            indent=2,
        )
        + "\n"
    )
    (OUTPUT / "harness-sha256.txt").write_text(
        hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
        + "  qa/portal-token-administration/journey.py\n"
    )
    print(json.dumps({"verdict": verdict, "runner_seconds": runner_seconds}))
    return 0 if verdict == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
