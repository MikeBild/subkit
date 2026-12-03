#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}"
apps=("$QA_RUNTIME"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app=${apps[0]}
bin=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
work=$(mktemp -d "$QA_RUNTIME/preferences-XXXXXX")
evidence="$QA_RUNTIME/evidence"
mkdir -p "$evidence"
bash qa/desktop/compile-swift-driver.sh qa/desktop/preferences-persistence.swift "$work/driver"
pid=""
stop() {
  [[ -n "$pid" ]] || return 0
  if kill -0 "$pid" 2>/dev/null; then
    "$work/driver" "$pid" quit "$evidence" || return 1
    for (( tick=0; tick<100; tick++ )); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    if kill -0 "$pid" 2>/dev/null; then return 1; fi
  fi
  wait "$pid" || true
  pid=""
}
cleanup() {
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then kill "$pid" || true; fi
  if [[ -f "$work/console" ]]; then
    python3 qa/evidence.py cli < "$work/console" > "$evidence/preferences-console.log"
  fi
}
trap cleanup EXIT
launch() {
  "$app/Contents/MacOS/$bin" --user-data-dir="$work/profile" >>"$work/console" 2>&1 &
  pid=$!
}
launch
"$work/driver" "$pid" mutate "$evidence"
if python3 -c 'import json,sys; sys.exit(json.load(open(sys.argv[1]))["status"] != "passed")' "$evidence/preference-mutate.json"; then
  stop
  launch
  "$work/driver" "$pid" verify "$evidence"
fi
stop
python3 - "$evidence" <<'PY'
import json, subprocess, sys
from pathlib import Path
folder = Path(sys.argv[1])
observations = {}
for phase in ("mutate", "verify"):
    src = folder / f"preference-{phase}.json"
    if src.exists():
        observations[phase] = json.loads(src.read_text())
status = observations.get("verify", observations["mutate"])["status"]
subprocess.run([sys.executable, "qa/spec-result.py", "--case", "desktop-language-persists",
    "--title", "Desktop user keeps the chosen language after relaunch", "--step", "switch-reopen-restore",
    "--action", "Change language in Settings, quit, reopen the same profile, inspect and restore the selection",
    "--expected", "A new process shows the chosen language and the original preference can be restored",
    "--actual", json.dumps(observations), "--status", status,
    "--evidence", "; ".join(f"preference-{phase}.json" for phase in observations)], check=True)
print("desktop-language-persists", status)
sys.exit(1 if status == "failed" else 0)
PY
