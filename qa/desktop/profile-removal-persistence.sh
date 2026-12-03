#!/usr/bin/env bash
# Prepared-only native journey. It is intentionally not wired into a workflow:
# a consolidated hosted macOS batch must provide a copied, disposable signed-in
# profile seed and the exact server host to remove.
set -euo pipefail
umask 077

: "${QA_RUNTIME:?}"
: "${QA_DESKTOP_PROFILE_SEED:?path to a disposable, signed-in profile seed}"
: "${QA_DESKTOP_REMOVE_PROFILE_HOST:?exact disposable server host shown in Settings}"

runtime_root=$(cd "$QA_RUNTIME" && pwd -P)
seed=$(cd "$QA_DESKTOP_PROFILE_SEED" && pwd -P)
case "$seed" in
  "$runtime_root"/*) ;;
  *) echo "QA_DESKTOP_PROFILE_SEED must be below QA_RUNTIME" >&2; exit 2 ;;
esac
[[ -d "$seed" ]]
[[ -n "$QA_DESKTOP_REMOVE_PROFILE_HOST" ]]

apps=("$QA_RUNTIME"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app=${apps[0]}
executable=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
work=$(mktemp -d "$runtime_root/profile-removal.XXXXXX")
profile="$work/profile"
evidence="$QA_RUNTIME/evidence"
mkdir -p "$evidence"
ditto "$seed" "$profile"
bash qa/desktop/compile-swift-driver.sh qa/desktop/profile-removal-persistence.swift "$work/driver"

pid=""
stop() {
  [[ -n "$pid" ]] || return 0
  "$work/driver" "$pid" "$evidence" quit "$QA_DESKTOP_REMOVE_PROFILE_HOST" >/dev/null 2>&1 || true
  for _ in {1..50}; do
    kill -0 "$pid" 2>/dev/null || { pid=""; return 0; }
    sleep 0.1
  done
  # Fallback only for the exact child PID launched below.
  kill -TERM "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=""
}
cleanup() {
  stop
  # The modified copied profile is the cleanup boundary; the seed stays untouched.
  rm -rf "$work"
}
trap cleanup EXIT

launch() {
  "$app/Contents/MacOS/$executable" --user-data-dir="$profile" >"$work/desktop.log" 2>&1 &
  pid=$!
  for _ in {1..80}; do
    kill -0 "$pid" 2>/dev/null || { echo "Desktop exited before the native journey" >&2; return 1; }
    sleep 0.1
  done
}

launch
"$work/driver" "$pid" "$evidence" mutate "$QA_DESKTOP_REMOVE_PROFILE_HOST"
stop

launch
"$work/driver" "$pid" "$evidence" verify "$QA_DESKTOP_REMOVE_PROFILE_HOST"
stop

python3 - <<'PY'
import json
import os
import subprocess
from pathlib import Path

evidence = Path(os.environ["QA_RUNTIME"]) / "evidence"
observations = []
for name in ("profile-removal-mutate.json", "profile-removal-verify.json"):
    path = evidence / name
    data = json.loads(path.read_text()) if path.exists() else {
        "status": "blocked", "reason": "missing native phase result"
    }
    observations.append((name, data))

statuses = [data.get("status") for _, data in observations]
if statuses == ["passed", "passed"]:
    outcome = "passed"
elif "failed" in statuses:
    outcome = "failed"
else:
    outcome = "inconclusive"

actual = json.dumps(
    {name: {"status": data.get("status"), "reason": data.get("reason"),
            "actual": data.get("actual")} for name, data in observations},
    sort_keys=True,
)
subprocess.run([
    "python3", "qa/spec-result.py",
    "--case", "desktop-settings-remove-disposable-profile-persist",
    "--title", "Remove a disposable server profile and confirm it stays removed after relaunch",
    "--step", "native-accessibility",
    "--action", "Remove the explicitly named disposable profile in Settings, relaunch the same copied profile, and read back its absence.",
    "--expected", "The named disposable profile is absent after confirmation and fresh-process relaunch; the original seed remains unchanged.",
    "--actual", actual,
    "--status", outcome,
    "--evidence", "profile-removal-mutate.json,profile-removal-verify.json",
], check=True)
PY
