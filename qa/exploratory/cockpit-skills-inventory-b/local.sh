#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"

reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/exploratory/cockpit-skills-inventory-b" "$1" "$reservation"
verifier=qa/exploratory/package18-recipes/verify-log.py
git diff --exit-code HEAD -- "$verifier"
sha256sum qa/exploratory/cockpit-skills-inventory-b/cases.mjs qa/exploratory/package18-recipes/verify-log.py >> "$QA_RESULTS/harness.sha256"

python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
QA_DEPLOYMENT_MODE=local_workspace qa_launcher_start_engine
node "$QA_JOURNEY_DIR/journey.mjs" "$reservation"
python3 "$verifier" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
