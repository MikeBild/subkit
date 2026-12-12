#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"

reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/exploratory/cockpit-source-view-b" "$1" "$reservation"
verifier=qa/exploratory/package18-recipes/verify-log.py
git diff --exit-code HEAD -- "$verifier" qa/lib/browser-readiness.mjs
sha256sum "$verifier" qa/lib/browser-readiness.mjs >> "$QA_RESULTS/harness.sha256"

export QA_RELEASE_CACHE="$PWD/../package18-asset-cache"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT" --legacy-bulk-reservation
QA_DEPLOYMENT_MODE=local_workspace qa_launcher_start_engine --resolved-cache
sha256sum "$QA_JOURNEY_DIR"/{isolated.mjs,restart.sh} >> "$QA_RESULTS/harness.sha256"
if jq -e '.selectedCases == ["cockpit-source-view-query-isolated-first-navigation"]' "$reservation" >/dev/null; then
  if QA_SOURCE_PHASE=prepare node "$QA_JOURNEY_DIR/journey.mjs"; then
    source "$QA_JOURNEY_DIR/restart.sh"
    qa_sources_restart_engine
    QA_SOURCE_PHASE=measure node "$QA_JOURNEY_DIR/journey.mjs"
  fi
else
  node "$QA_JOURNEY_DIR/journey.mjs"
fi
python3 "$verifier" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
