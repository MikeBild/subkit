#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
output=$(realpath -m "${1:?Supply a new evidence directory}")
test ! -e "$output"
coord=$(mktemp -d)
export QA_PWA_COORDINATION="$coord"
runner=qa/exploratory/installed-cockpit-positive/run.sh
journey="$root/qa/exploratory/installed-cockpit-lifecycle"
peer=
cleanup(){
  local status=$?
  touch "$coord/done"
  if [[ -n "$peer" ]]; then wait "$peer" || status=1; fi
  rm -rf "$coord"
  exit "$status"
}
trap cleanup EXIT
"$runner" "$output/workspace-b" "$journey/workspace-b.mjs" &
peer=$!
"$runner" "$output/workspace-a" "$journey/journey.mjs"
