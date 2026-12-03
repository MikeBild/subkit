#!/usr/bin/env bash
# Compile a checked-in native driver and preserve a scoped failure receipt.
set -euo pipefail
umask 077
: "${QA_RUNTIME:?}"
source_file=$1
output=$2
case "$source_file" in qa/desktop/*.swift) ;; *) exit 2 ;; esac
driver=${source_file##*/}
scope=${QA_NATIVE_STAGE:-standalone}
[[ "$scope" =~ ^[a-z0-9-]+$ && "$driver" =~ ^[a-z0-9-]+\.swift$ ]]
log=$(mktemp "$QA_RUNTIME/swiftc-XXXXXX")
trap 'rm -f "$log"' EXIT
phase=typecheck
if swiftc -typecheck "$source_file" >"$log" 2>&1; then
  phase=compile
  if swiftc "$source_file" -o "$output" >"$log" 2>&1; then exit 0; else rc=$?; fi
else
  rc=$?
fi
mkdir -p "$QA_RUNTIME/evidence"
python3 - "$log" "$QA_RUNTIME/evidence/swift-driver-$scope-${driver%.swift}.json" "$driver" "$phase" "$rc" <<'PY'
import json
from pathlib import Path
import re
import sys

log, receipt, driver, phase, code = sys.argv[1:]
source = Path(log).read_text(errors="replace")
locations = sorted({
    (int(line), int(column))
    for line, column in re.findall(rf"{re.escape(driver)}:(\d+):(\d+): error:", source)
})
categories = {
    "type_conversion": r"cannot convert value of type|cannot convert return expression",
    "missing_member": r"has no member",
    "ambiguous_expression": r"type of expression is ambiguous",
    "unresolved_symbol": r"cannot find .* in scope",
}
diagnostics = sorted({kind for kind, pattern in categories.items()
                      if any(re.search(pattern, message) for message in re.findall(
                          rf"{re.escape(driver)}:\d+:\d+: error: ([^\n]+)", source))})
Path(receipt).write_text(json.dumps({
    "status": "harness_error",
    "driver": driver,
    "phase": phase,
    "exit_code": int(code),
    "diagnostic_categories": diagnostics,
    "error_locations": [{"line": line, "column": column} for line, column in locations],
}, indent=2) + "\n")
PY
printf 'Swift driver %s failed during %s (exit %s).\n' "$driver" "$phase" "$rc" >&2
exit "$rc"
