#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/exploratory/mcp-skill-catalog-b" "$1" "$reservation"
sources=(qa/exploratory/mcp-integration-inventory/verify-log.py qa/exploratory/mcp-member-task/client.mjs)
git diff --exit-code HEAD -- "${sources[@]}"
sha256sum "${sources[@]}" >> "$QA_RESULTS/harness.sha256"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
QA_DEPLOYMENT_MODE=server qa_launcher_start_engine --allow-mock
QA_SKILL_BOOTSTRAP="$QA_BOOTSTRAP_KEY" node "$QA_JOURNEY_DIR/journey.mjs"
python3 qa/exploratory/mcp-integration-inventory/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
