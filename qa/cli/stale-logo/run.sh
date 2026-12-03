#!/usr/bin/env bash
set -euo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
cd "$dir/../../.."
test -z "$(git status --porcelain --untracked-files=no)"
output=$(realpath -m "${1:?Supply an empty output directory}")
export QA_AUDIT_CORRELATION=1
status=0
bash qa/exploratory/installed-cockpit-positive/run.sh "$output" "$dir/journey.mjs" || status=$?
git rev-parse HEAD > "$output/qa-commit.txt"
sha256sum qa/cli/stale-logo/{run.sh,journey.mjs} qa/exploratory/{installed-cockpit-positive/run.sh,engine-request-proof.mjs} qa/cloud/audit-engine-evidence.py qa/release.py qa/release-public-key.pem qa/provider-suites/compose-teardown.sh qa/exploratory/branding/{light.jpg,dark.jpg} > "$output/harness-sha256.txt"
exit "$status"
