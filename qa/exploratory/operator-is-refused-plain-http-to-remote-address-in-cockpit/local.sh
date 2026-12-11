#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
source "$root/qa/lib/local-fixture-launcher.sh"

reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/exploratory/operator-is-refused-plain-http-to-remote-address-in-cockpit" "$1" "$reservation"
extra=("$QA_JOURNEY_DIR"/{decide.mjs,fixture.mjs,verify-log.py} qa/lib/{assertion_proof.py,local-fixture.mjs,local-fixture-launcher.sh})
git diff --exit-code HEAD -- "${extra[@]}"
sha256sum "${extra[@]}" >> "$QA_RESULTS/harness.sha256"
export QA_ZONE_TOKEN
QA_ZONE_TOKEN=$(openssl rand -hex 32)

python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
QA_DEPLOYMENT_MODE=local_workspace qa_launcher_start_engine
qa_start_local_fixture
node "$QA_JOURNEY_DIR/journey.mjs"
python3 "$QA_JOURNEY_DIR/verify-log.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
