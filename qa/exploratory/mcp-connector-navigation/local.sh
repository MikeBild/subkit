#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"

reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/exploratory/mcp-connector-navigation" "$1" "$reservation"
dependencies=(qa/exploratory/mcp-member-task/client.mjs qa/exploratory/mcp-integration-inventory/verify-log.py)
git diff --exit-code HEAD -- "${dependencies[@]}"
sha256sum "${dependencies[@]}" >> "$QA_RESULTS/harness.sha256"

export QA_RELEASE_CACHE="$PWD/../package18-asset-cache"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT" --legacy-bulk-reservation
QA_DEPLOYMENT_MODE=local_workspace qa_launcher_start_engine --resolved-cache

node "$QA_JOURNEY_DIR/journey.mjs"
python3 qa/exploratory/mcp-integration-inventory/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
