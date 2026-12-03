#!/usr/bin/env python3
"""Authenticated readback for the native backup test after each operator action."""
import argparse
import json
import os
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request
import uuid
PIN = __import__("json").loads((__import__("pathlib").Path(__file__).resolve().parents[2] / "qa/coverage/release-pin.json").read_text())


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def identifier(value):
    return str(uuid.UUID(value))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("before", "later", "restored"))
    parser.add_argument("profile", type=Path)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("workflow", type=identifier)
    parser.add_argument("execution", type=identifier)
    args = parser.parse_args()
    profile = args.profile.resolve(strict=True)
    require(profile.name == "profile" and profile.parent.name.startswith("local-workspace-"),
            "The test requires the owned disposable local profile")
    require(not args.receipt.exists() if args.phase == "before" else args.receipt.is_file(),
            "Start a new receipt before the native manual backup")
    state_path = profile / "local/default/local-engine.json"
    require(state_path.resolve().is_relative_to(profile), "State must stay within the disposable profile")
    port = json.loads(state_path.read_text())["port"]
    require(type(port) is int and 0 < port <= 65535, "Invalid local engine port")
    base = f"http://127.0.0.1:{port}"
    key = os.environ["QA_NATIVE_FIXTURE_API_KEY"]

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def get(path):
        request = urllib.request.Request(base + path, headers={"Authorization": "Bearer " + key})
        with opener.open(request, timeout=12) as response:
            return json.load(response)

    health = get("/ready")
    require(health["status"] == "ready" and health["version"] == PIN["tag"].removeprefix("v"), "Expected exact local release readiness")
    workflow = get("/v1/workflows/" + args.workflow)
    require(workflow["slug"] == "native-backup-fixture", "Unexpected workflow fixture slug")
    current = identifier(workflow["current_version_id"])
    execution = get("/v1/executions/" + args.execution)
    require(execution["id"] == args.execution and execution["workflow_id"] == args.workflow,
            "Execution does not belong to the fixture")
    require(execution["status"] == "succeeded" and execution["workflow_version_id"] == current,
            "Expected a succeeded run of the current fixture version")
    marker = "after-backup" if args.phase == "later" else "before-backup"
    require(execution["result_markdown"] == marker, "Unexpected persisted output")
    history = get("/v1/executions?" + urllib.parse.urlencode({"workflow_id": args.workflow, "limit": 50}))
    ids = [row["id"] for row in history["items"]]
    require(history["total"] == len(ids) and not history.get("next_cursor"), "Fixture history is incomplete")
    require(args.execution in ids, "Execution is missing from unfiltered fixture history")
    new = {"version": current, "run": args.execution, "output": marker, "history": ids}
    receipt = {"workflow": args.workflow, "release": health["version"]} if args.phase == "before" else json.loads(args.receipt.read_text())
    require(receipt["workflow"] == args.workflow and receipt["release"] == health["version"],
            "Workflow or release changed between phases")
    if args.phase == "later":
        require("later" not in receipt and current != receipt["before"]["version"]
                and args.execution != receipt["before"]["run"] and receipt["before"]["run"] in ids,
                "Later run must be distinct and retain the baseline history")
    if args.phase == "restored":
        before, later = receipt["before"], receipt["later"]
        historical = get("/v1/executions/" + before["run"])
        require(current == before["version"] and historical["workflow_version_id"] == current
                and historical["result_markdown"] == before["output"]
                and before["run"] in ids and later["run"] not in ids
                and args.execution not in {before["run"], later["run"]},
                "Restored version or historical distinction did not match the backup")
    receipt[args.phase] = new
    temporary = args.receipt.with_suffix(".tmp")
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as stream:
        json.dump(receipt, stream, indent=2)
        stream.write("\n")
    temporary.replace(args.receipt)


if __name__ == "__main__":
    main()
