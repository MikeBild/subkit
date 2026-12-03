#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root"
output=$(realpath -m "${1:?Supply an empty report directory}")
harness=(qa/task-criterion/run.sh qa/task-criterion/journey.mjs qa/task-budget/run.sh qa/task-budget/provider.mjs qa/release.py qa/evidence.py qa/provider-suites/compose-teardown.sh qa/exploratory/mcp-member-task/client.mjs)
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
QA_FIRST_PARTY_DIAGNOSTICS=1 QA_RELEASE_TAG=$QA_PIN_TAG bash qa/task-budget/run.sh "$output" task-criterion || result=$?
printf '%s\n' "$commit" >"$output/qa-commit.txt"
printf '%s\n' "$hashes" >"$output/harness-sha256.txt"
exit "$result"
