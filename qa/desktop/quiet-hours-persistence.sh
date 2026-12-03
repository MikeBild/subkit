#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}" "${QA_VERSION:?}" "${QA_RELEASE_TAG:?}"

apps=("$QA_RUNTIME"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app=${apps[0]}
binary=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
work=$(mktemp -d "$QA_RUNTIME/quiet-hours-XXXXXX")
evidence="$QA_RUNTIME/evidence"
mkdir -p "$evidence"
codesign --verify --deep --strict "$app"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")" = "$QA_VERSION"
bash qa/desktop/compile-swift-driver.sh qa/desktop/quiet-hours-persistence.swift "$work/driver"
"$work/driver" --self-test >"$evidence/quiet-hours-driver-self-test.json"

pid=
launch() {
  "$app/Contents/MacOS/$binary" --user-data-dir="$work/profile" >>"$work/console" 2>&1 &
  pid=$!
}
stop() {
  [[ -n "$pid" ]] || return 0
  if kill -0 "$pid" 2>/dev/null; then
    "$work/driver" "$pid" restore "$evidence" >/dev/null 2>&1 || true
    "$work/driver" "$pid" verify "$evidence" >/dev/null 2>&1 || true
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 1 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.1; done
  fi
  wait "$pid" 2>/dev/null || true
  pid=
}
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    # The driver restores only after a readable mutation receipt; any failed
    # restore remains visible in evidence rather than being hidden by cleanup.
    "$work/driver" "$pid" restore "$evidence" >/dev/null 2>&1 || true
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  if [[ -f "$work/console" ]]; then
    python3 qa/evidence.py cli <"$work/console" >"$evidence/quiet-hours-console.log"
  fi
}
trap cleanup EXIT

status() {
  python3 - "$1" <<'PY'
import json, sys
from pathlib import Path
path = Path(sys.argv[1])
print(json.loads(path.read_text()).get("status", "inconclusive") if path.exists() else "inconclusive")
PY
}

launch
"$work/driver" "$pid" mutate "$evidence"
mutate=$(status "$evidence/quiet-hours-mutate.json")
if [[ "$mutate" != inconclusive ]]; then
  # A mutation may have partly applied before an AX error. Always use a fresh
  # process for independent readback and then attempt restoration.
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  pid=
  launch
  "$work/driver" "$pid" verify "$evidence" || true
  "$work/driver" "$pid" restore "$evidence" || true
fi
kill "$pid" 2>/dev/null || true
wait "$pid" 2>/dev/null || true
pid=

python3 - "$evidence" <<'PY'
import json
import subprocess
import sys
from pathlib import Path

folder = Path(sys.argv[1])
items = {}
for phase in ("mutate", "verify", "restore"):
    path = folder / f"quiet-hours-{phase}.json"
    if path.exists():
        items[phase] = json.loads(path.read_text())
statuses = [item.get("status", "inconclusive") for item in items.values()]
if not items or "failed" in statuses:
    outcome = "failed" if "failed" in statuses else "inconclusive"
elif len(items) != 3 or any(status != "passed" for status in statuses):
    outcome = "inconclusive"
else:
    outcome = "passed"

subprocess.run([
    sys.executable, "qa/spec-result.py",
    "--case", "desktop-settings-quiet-hours-persist",
    "--title", "Desktop user keeps a quiet-hours schedule across a fresh launch",
    "--step", "set-cross-midnight-relaunch-restore",
    "--action", "Open visible Desktop Settings, enable Quiet hours, set 23:17 to 00:43, quit, reopen the same disposable profile, read the controls, then restore the original values",
    "--expected", "A fresh process visibly retains the enabled cross-midnight schedule and the original toggle and two time values are restored",
    "--actual", json.dumps(items, sort_keys=True),
    "--status", outcome,
    "--evidence", "; ".join(f"quiet-hours-{phase}.json" for phase in items) + "; quiet-hours-console.log",
], check=True)
print("desktop-settings-quiet-hours-persist", outcome)
raise SystemExit(1 if outcome == "failed" else 0)
PY
