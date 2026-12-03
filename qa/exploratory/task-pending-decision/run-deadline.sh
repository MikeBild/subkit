#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
output=$(realpath -m "${1:?Supply an empty report directory}")
harness=(qa/exploratory/task-pending-decision/run-deadline.sh qa/exploratory/task-pending-decision/journey.mjs qa/exploratory/installed-cockpit-positive/run.sh qa/release.py qa/evidence.py)
git diff --exit-code HEAD -- "${harness[@]}"
for file in "${harness[@]}"; do git cat-file -e "HEAD:$file"; done
commit=$(git rev-parse HEAD)
staging=$(mktemp -d)
checkout="$staging/qa"
cleanup() {
  if [[ -d "$checkout" ]]; then git -C "$root" worktree remove --force "$checkout"; fi
  rmdir "$staging"
}
trap cleanup EXIT
git worktree add --quiet --detach "$checkout" "$commit"
ln -s "$root/qa/node_modules" "$checkout/qa/node_modules"
cd "$checkout"
hashes=$(sha256sum "${harness[@]}")
result=0
QA_TASK_DECISION_DEADLINE=1 QA_TASK_DECISION_STRICT=1 bash qa/exploratory/installed-cockpit-positive/run.sh "$output" \
  "$checkout/qa/exploratory/task-pending-decision/journey.mjs" || result=$?
printf '%s\n' "$commit" >"$output/qa-commit.txt"
printf '%s\n' "$hashes" >"$output/harness-sha256.txt"
exit "$result"
