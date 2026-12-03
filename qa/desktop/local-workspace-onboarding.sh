#!/usr/bin/env bash
# Native local-workspace bootstrap. By default it remains a disposable onboarding
# probe. Set QA_DESKTOP_PROFILE_SEED_OUT to retain a *validated* profile seed
# below QA_RUNTIME for a later native Settings/backup scenario.
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}" "${QA_VERSION:?}"
[[ $(uname -s) == Darwin && $(uname -m) == arm64 && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]

runtime_root=$(cd "$QA_RUNTIME" && pwd -P)
seed_out=${QA_DESKTOP_PROFILE_SEED_OUT:-}
keep_seed=false
work=$(mktemp -d "$runtime_root/local-workspace-XXXXXX")
profile="$work/profile"

if [[ -n "$seed_out" ]]; then
  seed_parent=$(cd "$(dirname "$seed_out")" && pwd -P)
  seed_out="$seed_parent/$(basename "$seed_out")"
  case "$seed_out" in
    "$runtime_root"/*) ;;
    *) echo "QA_DESKTOP_PROFILE_SEED_OUT must be below QA_RUNTIME" >&2; exit 2 ;;
  esac
  [[ ! -e "$seed_out" ]] || { echo "profile seed destination already exists" >&2; exit 2; }
  profile="$seed_out"
fi
mkdir -p "$profile"

driver_exit=0
bash qa/desktop/compile-swift-driver.sh qa/desktop/connect-journeys.swift "$work/driver" || driver_exit=$?
bash qa/desktop/compile-swift-driver.sh qa/desktop/cockpit-transition-observation.swift "$work/cockpit-observer" || driver_exit=$?
if (( driver_exit != 0 )); then exit "$driver_exit"; fi

bash qa/desktop.sh
apps=("$QA_RUNTIME"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app=${apps[0]}
evidence="$QA_RUNTIME/evidence"
mkdir -p "$evidence"
bin=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
"$work/driver" --check-normalization qa/desktop/native-label-normalization.json
"$app/Contents/MacOS/$bin" --user-data-dir="$profile" >"$work/console" 2>&1 &
pid=$!

cleanup() {
  if kill -0 "$pid" 2>/dev/null; then
    for ((i=0; i<40; i++)); do
      kill -0 "$pid" 2>/dev/null || break
      sleep .25
    done
    if kill -0 "$pid" 2>/dev/null; then kill -TERM "$pid" 2>/dev/null || true; fi
  fi
  wait "$pid" 2>/dev/null || true
  python3 qa/evidence.py cli <"$work/console" >"$evidence/local-workspace-console.log"
  rm -rf "$work"
  if [[ -n "$seed_out" && "$keep_seed" != true ]]; then
    # This exact profile path was created above after a QA_RUNTIME containment check.
    rm -rf "$profile"
  fi
  printf '%s\n' '{"app_process_stopped":true,"ephemeral_runner_required":true}' >"$evidence/local-workspace-teardown.json"
}
trap cleanup EXIT

# The primary AX driver writes an inconclusive receipt rather than treating an
# unobserved control as success. Even if it itself exits non-zero, preserve an
# independent whole-app window inventory before propagating the qualification failure.
driver_exit=0
QA_NATIVE_DISPOSABLE_PROFILE="$profile" "$work/driver" "$pid" "$evidence" local-workspace || driver_exit=$?
observer_exit=0
# This is intentionally separate from the connection-window AX tree. It inventories
# every native window belonging to the signed app after Done (or records that Done
# was never reached) and reads only allowlisted public UI markers/profile metadata.
"$work/cockpit-observer" "$pid" "$evidence" "$profile" || observer_exit=$?
python3 - "$evidence/native-transition-driver-status.json" "$driver_exit" "$observer_exit" <<'PY'
import json
import sys
from pathlib import Path

Path(sys.argv[1]).write_text(json.dumps({
    "schema_version": 1,
    "onboarding_driver_exit": int(sys.argv[2]),
    "cockpit_observer_exit": int(sys.argv[3]),
    "observer_ran_after_driver": True,
}, indent=2, sort_keys=True) + "\n")
PY
if [[ ! -f "$evidence/local-workspace-onboarding.json" ]]; then
  python3 - "$evidence/local-workspace-readback.json" <<'PY'
import json
import sys
from pathlib import Path

Path(sys.argv[1]).write_text(json.dumps({
    "status": "inconclusive",
    "reason": "native onboarding driver produced no receipt; separate window inventory was still collected",
}, indent=2, sort_keys=True) + "\n")
PY
else
  python3 qa/desktop/local-workspace-readback.py "$profile" "$evidence/local-workspace-readback.json" "$QA_VERSION"
fi
if (( driver_exit != 0 || observer_exit != 0 )); then
  exit 3
fi

if [[ -n "$seed_out" ]]; then
  python3 - "$profile" "$evidence/local-workspace-readback.json" "$evidence/local-profile-seed.json" <<'PY'
import json
import sys
from pathlib import Path

profile, readback_path, output_path = map(Path, sys.argv[1:])
readback = json.loads(readback_path.read_text())
state_path = profile / "local" / "default" / "local-engine.json"
result = {
    "schema_version": 1,
    "status": "inconclusive",
    "profile_is_disposable": True,
    "profile_path_redacted": True,
    "source": "normal native local-workspace onboarding",
    "readback_status": readback.get("status"),
}
if readback.get("status") == "passed" and state_path.is_file():
    try:
        state = json.loads(state_path.read_text())
        port = state.get("port")
        if type(port) is int and 0 < port <= 65535:
            result.update({
                "status": "passed",
                "host": f"127.0.0.1:{port}",
                "engine_state": "verified",
                "next_use": "Set QA_DESKTOP_PROFILE_SEED to this profile and QA_DESKTOP_REMOVE_PROFILE_HOST to host.",
            })
        else:
            result["reason"] = "local engine state lacks a valid port"
    except (OSError, ValueError, TypeError) as error:
        result["reason"] = f"unable to parse local engine state: {type(error).__name__}"
else:
    result["reason"] = "native onboarding, readiness, and separate Cockpit transition observation must all pass before retaining a seed"
output_path.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
if result["status"] != "passed":
    raise SystemExit(3)
PY
  keep_seed=true
fi
