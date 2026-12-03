#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
test -z "$(git status --porcelain --untracked-files=no)"
out=$(realpath -m "${1:?Supply a new evidence directory}")
export QA_AUDIT_CORRELATION=1
if [[ "${QA_PACKAGE27_ROUND:-}" == 4 ]]; then
  export QA_FIRST_ENGINE_CONFIG="$PWD/qa/cli/package27/round4-engine-config.json"
fi
status=0
qa/exploratory/installed-cockpit-positive/run.sh "$out" "$PWD/qa/cli/package27/journey.mjs" || status=$?
git rev-parse HEAD > "$out/qa-commit.txt"
harness=(qa/cli/package27/{run.sh,journey.mjs})
if [[ -n "${QA_PACKAGE27_ROUND:-}" ]]; then harness+=("qa/cli/package27/round${QA_PACKAGE27_ROUND}.mjs"); fi
if [[ "${QA_PACKAGE27_ROUND:-}" == 4 ]]; then harness+=(qa/cli/package27/round4-engine-config.json); fi
sha256sum "${harness[@]}" qa/exploratory/installed-cockpit-positive/run.sh \
  qa/cloud/audit-engine-evidence.py qa/release.py qa/release-public-key.pem \
  qa/provider-suites/compose-teardown.sh > "$out/harness-sha256.txt"
exit "$status"
