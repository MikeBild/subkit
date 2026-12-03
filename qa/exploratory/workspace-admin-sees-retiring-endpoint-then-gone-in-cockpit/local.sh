#!/usr/bin/env bash
# QA-12 signed-release launcher for the attention overview.
set -euo pipefail
umask 077
cd "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
source qa/release-pin.sh
source qa/lib/attention-runtime.sh
journey_dir=qa/exploratory/workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit
export QA_RESULTS=${1:?Supply a reserved evidence directory}
reservation=${2:-$QA_RESULTS/reservation.json}
[[ -f "$reservation" && ! -e "$QA_RESULTS/result.json" ]]
mkdir -p "$QA_RESULTS"
attention_prepare
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
cp "$QA_RUNTIME/evidence/release.json" "$QA_RESULTS/release.json"
[[ $(jq -er .product_commit "$QA_RESULTS/release.json") == "$QA_PIN_COMMIT" ]]
[[ $(jq -er .release.commit "$reservation") == "$QA_PIN_COMMIT" ]]
attention_start
node "$journey_dir/journey.mjs"
python3 "$journey_dir/verify-log.py" "$QA_ENGINE_LOG" "$QA_RESULTS"
