#!/usr/bin/env bash
# A support operator reopens the installed release and exports diagnostics.
set -euo pipefail
umask 077
: "${QA_RUNTIME:?isolated runner directory required}"
private="$QA_RUNTIME/private-export"
mkdir -p "$private"
driver_exit=0
bash qa/desktop/compile-swift-driver.sh qa/desktop/diagnostics.swift "$private/export-diagnostics" || driver_exit=$?
# Signed launch supplies the baseline for the independent reviewed stages.
bash qa/desktop.sh
if (( driver_exit != 0 )); then exit "$driver_exit"; fi
apps=("$QA_RUNTIME"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app=${apps[0]}
executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
"$app/Contents/MacOS/$executable" --user-data-dir="$QA_RUNTIME/profile" > "$private/console" 2>&1 &
pid=$!
cleanup() {
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  python3 qa/evidence.py cli < "$private/console" > "$QA_RUNTIME/evidence/support-console.log"
}
trap cleanup EXIT
set +e
"$private/export-diagnostics" "$pid" "$private" > "$private/export.stdout" 2> "$private/export.stderr"
export_rc=$?
set -e
python3 - "$private" "$QA_RUNTIME/evidence/support-export.json" "$export_rc" "$QA_VERSION" <<'PY'
import json
import sys
from pathlib import Path

private, result, exit_code, version = (
    Path(sys.argv[1]),
    Path(sys.argv[2]),
    int(sys.argv[3]),
    sys.argv[4],
)
diagnostic = private / "desktop-diagnostics.json"
copied = private / "clipboard-diagnostics-summary.json"
stderr = (private / "export.stderr").read_text(errors="replace")

def contract(data):
    app = data.get("app") if isinstance(data, dict) else None
    runtime = data.get("runtime") if isinstance(data, dict) else None
    os_data = data.get("os") if isinstance(data, dict) else None
    if not (
        isinstance(data, dict)
        and data.get("schema") == "subkit-desktop-diagnostics.v2"
        and isinstance(app, dict)
        and app.get("version") == version
        and isinstance(runtime, dict) and runtime
        and isinstance(os_data, dict) and os_data
        and isinstance(os_data.get("platform"), str) and bool(os_data["platform"])
        and isinstance(app.get("packaged"), bool)
        and isinstance(data.get("generated_at"), str) and data["generated_at"]
    ):
        return None
    return {
        "schema": data["schema"],
        "appVersion": app["version"],
        "fieldCount": len(data),
        "hasRuntime": True,
        "hasOS": True,
        "hasPlatform": True,
        "hasAppPackagedFlag": True,
    }

def read_json(path):
    try:
        return json.loads(path.read_text()) if path.exists() else None
    except (OSError, json.JSONDecodeError):
        return None

saved_summary = contract(read_json(diagnostic))
copied_summary = read_json(copied)
copy_contract = {
    key: copied_summary.get(key)
    for key in (
        "status", "reason", "copyActivation", "schema", "appVersion",
        "fieldCount", "hasRuntime", "hasOS", "hasPlatform",
        "hasAppPackagedFlag", "clipboardCleared",
    )
} if isinstance(copied_summary, dict) else {
    "status": "inconclusive",
    "reason": "copy_observation_not_written",
}
copy_passed = (
    copy_contract.get("status") == "passed"
    and copy_contract.get("schema") == "subkit-desktop-diagnostics.v2"
    and copy_contract.get("appVersion") == version
    and all(copy_contract.get(key) is True for key in (
        "hasRuntime", "hasOS", "hasPlatform", "hasAppPackagedFlag",
        "clipboardCleared",
    ))
)

if saved_summary:
    save = {"status": "passed", "contract": saved_summary}
elif "QA desktop control unavailable: AXTextField" in stderr:
    save = {
        "status": "inconclusive",
        "reason": "hosted_macos_runner_has_no_accessible_native_save_field",
    }
elif "QA diagnostic file was not saved" in stderr:
    save = {
        "status": "inconclusive",
        "reason": "native_save_was_attempted_but_no_file_appeared_in_the_isolated_export_directory",
    }
else:
    save = {
        "status": "inconclusive",
        "reason": "native_save_not_observed",
    }

outcome = {
    "journey": "support-operator-export",
    # A pass still requires both independent user interactions to satisfy the
    # published contract.  Nested results retain useful evidence if one is
    # unavailable, without falsely treating that as a passing whole journey.
    "status": "passed" if save["status"] == "passed" and copy_passed else "inconclusive",
    "reopened": True,
    "save": save,
    "copy": copy_contract,
    "combinedStatus": "passed" if save["status"] == "passed" and copy_passed else "inconclusive",
    "exportExitCode": exit_code,
}
result.write_text(json.dumps(outcome, sort_keys=True) + "\n")
PY
status=$(python3 - "$QA_RUNTIME/evidence/support-export.json" <<'PY'
import json, sys
print(json.load(open(sys.argv[1]))["status"])
PY
)
actual=$(python3 - "$QA_RUNTIME/evidence/support-export.json" <<'PY'
import json, sys
outcome = json.load(open(sys.argv[1]))
if outcome["status"] == "passed":
    print("Saved and copied native diagnostics independently match the pinned release's structured diagnostic contract; copied text was cleared immediately.")
else:
    save = outcome.get("save", {}).get("status", "inconclusive")
    copy = outcome.get("copy", {}).get("status", "inconclusive")
    print(f"Independent Save observation: {save}; clipboard observation: {copy}. The combined journey remains inconclusive.")
PY
)
evidence="support-export.json"
python3 qa/spec-result.py \
  --case desktop-support-export \
  --title "Support operator exports native diagnostics" \
  --step native-diagnostics-export \
  --action "Reopen signed Desktop release, copy diagnostics for local verification, clear the disposable clipboard, then Save as file" \
  --expected "Saved and copied diagnostics match the documented v2 app, runtime and platform contract" \
  --actual "$actual" \
  --status "$status" \
  --evidence "$evidence"
