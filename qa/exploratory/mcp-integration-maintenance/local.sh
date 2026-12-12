#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"

reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/exploratory/mcp-integration-maintenance" "$1" "$reservation"
extra=("$QA_JOURNEY_DIR/verify-log.py" qa/exploratory/mcp-member-task/client.mjs)
git diff --exit-code HEAD -- "${extra[@]}"
sha256sum "${extra[@]}" >> "$QA_RESULTS/harness.sha256"

python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT" --legacy-bulk-reservation
QA_DEPLOYMENT_MODE=server QA_COMPOSE_OBJECT_STORE_NO_PROXY=1 qa_launcher_start_engine --resolved-cache --mock-provider
node "$QA_JOURNEY_DIR/journey.mjs"
python3 "$QA_JOURNEY_DIR/verify-log.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
