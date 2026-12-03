#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}" "${QA_VERSION:?}"
apps=("$QA_RUNTIME"/*.app)
[[ ${#apps[@]} == 1 && -d "${apps[0]}" ]]
app=${apps[0]}
binary=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$app/Contents/Info.plist")
work=$(mktemp -d "$QA_RUNTIME/settings-inventory-XXXXXX")
evidence="$QA_RUNTIME/evidence"
mkdir -p "$evidence"
codesign --verify --deep --strict "$app"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$app/Contents/Info.plist")" = "$QA_VERSION"
bash qa/desktop/compile-swift-driver.sh qa/desktop/settings-driver.swift "$work/driver"
"$app/Contents/MacOS/$binary" --user-data-dir="$work/profile" >"$work/console" 2>&1 &
pid=$!
cleanup() {
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
}
trap cleanup EXIT
"$work/driver" "$pid" "$evidence"
python3 - "$evidence/settings-inventory.json" <<'PY'
import json
import sys
from pathlib import Path
result = json.loads(Path(sys.argv[1]).read_text())
print("Settings AX inventory:", result["status"])
for target in result["targets"]:
    print(target["id"], target["status"])
PY
