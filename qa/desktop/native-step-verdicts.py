"""Publish workflow step outcomes without converting them to product case claims."""
import json
import os
import sys
from pathlib import Path

EVIDENCE = Path(os.environ["QA_RUNTIME"]) / "evidence"
EVIDENCE.mkdir(parents=True, exist_ok=True)


if sys.argv[1:] == ["--require-oidc"]:
    try:
        verdict = json.loads((EVIDENCE / "native-step-verdicts.json").read_text())
        observed = json.loads((EVIDENCE / "normal-server-signin-receipt.json").read_text())
        passed = (verdict["workflow_steps"]["fixture"] == "success"
                  and verdict["workflow_steps"]["visible_login"] == "success"
                  and observed["schema_version"] == 2
                  and observed["status"] == "passed"
                  and observed["authenticatedWorkspaceReadbackVerified"] is True)
    except (OSError, ValueError, TypeError, KeyError):
        passed = False
    if not passed:
        sys.exit("Required visible OIDC sign-in and relaunch did not pass. Independent evidence was retained.")
    sys.exit(0)


def outcome(name):
    value = os.environ.get(name, "")
    return value if value in {"success", "failure", "cancelled", "skipped"} else "unavailable"


steps = {
    "storage": outcome("OIDC_STORAGE"),
    "cli": outcome("OIDC_CLI"),
    "compiler": outcome("OIDC_COMPILER"),
    "accessibility": outcome("OIDC_ACCESS"),
    "fixture": outcome("OIDC_FIXTURE"),
    "visible_login": outcome("OIDC_LOGIN"),
    "independent_batch": outcome("NATIVE_BATCH"),
}
blocked = [name for name in ("cli", "compiler", "accessibility", "fixture") if steps[name] != "success"]
login = {"status": steps["visible_login"]}
if blocked and steps["visible_login"] in {"skipped", "unavailable"}:
    login = {"status": "blocked", "prerequisites": blocked}
if steps["visible_login"] == "success":
    try:
        observed = json.loads((EVIDENCE / "normal-server-signin-receipt.json").read_text())
        verified = (observed.get("schema_version") == 2 and observed.get("status") == "passed"
                    and observed.get("authenticatedWorkspaceReadbackVerified") is True)
        login = {"status": "passed" if verified else "inconclusive", "reason": observed.get("reason")}
    except (OSError, ValueError, AttributeError):
        login = {"status": "inconclusive", "reason": "sign_in_receipt_unavailable"}
report = {
    "workflow_steps": steps,
    "visible_oidc_login": login,
    "independent_native_batch": {"status": steps["independent_batch"], "case_receipt": "native-reviewed-batch.json"},
}
(EVIDENCE / "native-step-verdicts.json").write_text(json.dumps(report, indent=2) + "\n")
if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
    with Path(summary).open("a") as file:
        file.write(f'\n- Visible OIDC login: {login["status"]}\n')
        if login["status"] == "blocked":
            file.write(f'- Unmet OIDC prerequisites: {", ".join(blocked)}\n')
        file.write(f'- Independent native batch: {steps["independent_batch"]}\n')
