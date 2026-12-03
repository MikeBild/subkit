import json
import sys
from pathlib import Path

run, out = map(Path, sys.argv[1:])
report = json.loads((run / "observations.json").read_bytes())
release = json.loads((run / "release.json").read_bytes())
teardown = json.loads((run / "teardown.json").read_bytes())
assert teardown["cleanup_verified"] and teardown["remaining_project_resources"] == 0
assert report["signing_config"]["active_revision_after"] == report["signing_config"]["saved_revision"]
assert len(report["install_attempts"]) == 2
assert all(row["status"] == 500 and row["code"] == "internal_error" for row in report["install_attempts"])
assert not report["submissions"] and report["fixture"] == {"requests": [], "messages": []}
assert all(x == 0 for x in report["install_readback"].values())
out.mkdir(exist_ok=True)

def write(name, value):
    (out / name).write_text(json.dumps(value, indent=2) + "\n")

write("diagnostic.json", {"release": release["tag"], "product_commit": release["product_commit"],
    "engine_digest": release["asset_digests"]["engine_linux_x64"],
    "start_utc": (run / "start.txt").read_text().strip(), "end_utc": (run / "end.txt").read_text().strip(),
    "expected": "A self-managed workspace owner can install the Slack app and bind their installer identity.",
    "observed": "The active Slack signing configuration was loaded. Two authorized installs returned HTTP 500 internal_error. Fresh readbacks showed zero workspaces and zero installer links. No chat event was submitted and the independent Slack sink received no calls.",
    "signing_config": report["signing_config"], "readback": report["install_readback"],
    "provider_sink_calls": len(report["fixture"]["requests"])})
write("install-http.json", {"operations": [row for row in report["http"] if row["path"] in
    ("/v1/chat/workspaces", "/v1/chat/identities", "/v1/settings/platform.slack.signing_secret")],
    "install_responses": [{k: v for k, v in row.items() if k != "trace_id"} for row in report["install_attempts"]],
    "readback": report["install_readback"]})
write("install-payload-shape.json", {"route": "POST /v1/chat/workspaces",
    "synthetic_request": {"platform": "slack", "workspace_id": "TQA_SYNTHETIC",
        "installer_platform_user_id": "UQA_SYNTHETIC", "bot_token": "[omitted]", "default_channel": "CQA_SYNTHETIC"},
    "independent_control_omitted_optional_default_channel": True,
    "request_authentication": "authorized workspace owner's API key"})
events = [json.loads(line) for line in (run / "engine.jsonl").read_text().splitlines()]
runtime = [row for row in events if row.get("action") in ("settings.revision_restart_required",
           "revision.applied", "transaction.failed", "request.failed", "request.error",
           "chat_workspace.installed", "chat_identity.linked")]
detail = [json.loads(line) for line in (run / "install-runtime.jsonl").read_text().splitlines()]
write("install-runtime.json", {"actual_engine_events": runtime,
    "install_error_details": [row for row in detail if row["source"] == "engine"]})
