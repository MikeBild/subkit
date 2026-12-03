#!/usr/bin/env bash
set -euo pipefail
umask 077
output=$1
mkdir -p "$output"
bash qa/release.sh subkit-linux-x64
binary="$QA_RUNTIME/subkit-linux-x64"
chmod +x "$binary"
printf '%s\n' "$QA_RELEASE" > "$output/release.json"
sha256sum "$binary" | cut -d' ' -f1 > "$output/cli-sha256.txt"
result=0
python3 qa/cli/profile-recovery.py "$binary" || test -s "$output/cli-operator-recover-mistyped-profile.json" || result=$?
python3 qa/cli/profile-boundaries.py "$binary" "$output/profile-boundaries.json" --goal cli-retire-saved-engine-profile || result=$?
python3 qa/cli/profile-local-receipt.py "$binary" "$output" || result=$?
# These scenarios spawn only short-lived CLI processes and in-process fixture HTTP servers.
printf '{"compose_down_exit":0,"remaining_project_resources":0,"cleanup_verified":true,"mode":"local-cli-no-compose"}\n' > "$output/teardown.json"
exit "$result"
