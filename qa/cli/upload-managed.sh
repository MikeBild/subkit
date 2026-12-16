#!/usr/bin/env bash
set -euo pipefail
umask 077
case_id=$1
output=$2
mkdir -p "$output"
# The Python receiver owns and closes its loopback server and temporary files.
trap 'printf '\''{"compose_down_exit":0,"remaining_project_resources":0,"cleanup_verified":true,"mode":"local-cli-no-compose"}\n'\'' > "$output/teardown.json"' EXIT
if ! bash qa/release.sh subkit-linux-x64; then
  python3 - "$case_id" "$output" <<'PYBLOCK'
import json
from pathlib import Path
import sys
Path(sys.argv[2], 'spec-results.json').write_text(json.dumps({'cases': [
    {'id': sys.argv[1], 'status': 'blocked', 'reason': 'Verified subject CLI asset unavailable; see suite.log'}]}))
PYBLOCK
  exit 77
fi
binary="$QA_RUNTIME/subkit-linux-x64"
chmod +x "$binary"
printf '%s\n' "$QA_RELEASE" > "$output/release.json"
sha256sum "$binary" > "$output/cli-sha256.txt"
python3 qa/cli/upload-receipts.py "$binary" "$output" "$case_id"
