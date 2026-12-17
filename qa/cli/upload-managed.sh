#!/usr/bin/env bash
set -euo pipefail
umask 077
case_id=$1
output=$2
mkdir -p "$output"
owned_temp=""
receiver_pid=""
cleanup() {
  if [[ -n "$receiver_pid" ]]; then
    kill -TERM "$receiver_pid" 2>/dev/null || true
    wait "$receiver_pid" 2>/dev/null || true
  fi
  local verified=true remaining=0
  if [[ -n "$owned_temp" ]]; then
    rm -rf -- "$owned_temp" || true
    if [[ -e "$owned_temp" ]]; then verified=false; remaining=1; fi
  fi
  printf '{"compose_down_exit":0,"remaining_project_resources":%s,"cleanup_verified":%s,"mode":"local-cli-no-compose"}\n' "$remaining" "$verified" > "$output/teardown.json"
}
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
blocked() {
  printf '{"cases":[{"id":"%s","status":"blocked","reason":"%s"}]}\n' "$case_id" "$1" > "$output/spec-results.json"
  exit 77
}
command -v python3 >/dev/null || blocked "Python 3 is required"
if ! bash qa/release.sh subkit-linux-x64; then
  blocked "Verified subject CLI asset unavailable; see suite.log"
fi
owned_temp=$(mktemp -d)
export TMPDIR="$owned_temp"
binary="$QA_RUNTIME/subkit-linux-x64"
chmod +x "$binary"
printf '%s\n' "$QA_RELEASE" > "$output/release.json"
sha256sum "$binary" > "$output/cli-sha256.txt"
python3 qa/cli/upload-receipts.py "$binary" "$output" "$case_id" &
receiver_pid=$!
wait "$receiver_pid"
receiver_pid=""
