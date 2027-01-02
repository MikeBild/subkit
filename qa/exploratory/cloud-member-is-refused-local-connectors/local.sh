#!/usr/bin/env bash
# Runner-only J9. No Engine or database starts outside the hosted Linux journeys workflow.
set -euo pipefail
if [[ ${GITHUB_WORKFLOW_REF:-} != MikeBild/subkit/.github/workflows/journeys.yml@* ]]; then
  echo 'J9 requires the hosted Linux journeys runner (journeys.yml).' >&2
  exit 1
fi

root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$(dirname "${BASH_SOURCE[0]}")" "$1" "$reservation"
export QA_CODE="$root/qa" QA_DRIVER_USER
QA_DRIVER_USER="$(id -u):$(id -g)"
issuer="$QA_CODE/desktop/oidc-server-fixture/oidc-provider.mjs"
git diff --exit-code HEAD -- "$issuer"
sha256sum "$QA_JOURNEY_DIR"/{compose.yml,engine-config.json,onboarding.mjs} "$issuer" qa/coverage/release-pin.json >> "$QA_RESULTS/harness.sha256"

python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
[[ $(jq -er .engine_image "$QA_RESULTS/release.json") == "$QA_PIN_ENGINE_IMAGE" ]]
export QA_ENGINE_CONFIG_DIR="$QA_RUNTIME/engine-config"
mkdir "$QA_ENGINE_CONFIG_DIR"
cp "$QA_JOURNEY_DIR/engine-config.json" "$QA_ENGINE_CONFIG_DIR/subkit.config.json"
chmod 0777 "$QA_ENGINE_CONFIG_DIR"
chmod 0644 "$QA_ENGINE_CONFIG_DIR/subkit.config.json"
QA_LAUNCHER_COMPOSE+=(-f "$QA_JOURNEY_DIR/compose.yml")
qa_launcher_start_docker_engine
node_env=$("${QA_LAUNCHER_COMPOSE[@]}" exec -T engine printenv NODE_ENV)
[[ $node_env == development ]]
jq --arg mode "$node_env" '. + {node_env:$mode, model_provider:"mock", runner:"hosted Linux bulk runner"}' \
  "$QA_RESULTS/runtime.json" > "$QA_RUNTIME/j9-runtime.json"
mv "$QA_RUNTIME/j9-runtime.json" "$QA_RESULTS/runtime.json"
# A development Engine seeds its own operator workspace, so the first-run bootstrap is already closed.
export QA_OPERATOR_KEY
if ! QA_OPERATOR_KEY=$("${QA_LAUNCHER_COMPOSE[@]}" exec -T engine engine --issue-admin-key --tenant default |
    sed -n 's/^ key: *//p') || [[ $QA_OPERATOR_KEY != wf_live_* ]]; then
  jq -n '{stage:"operator key",exit_code:1,
    error:"operator key: the Engine did not issue an admin key for the seeded workspace"}' > "$QA_RESULTS/runner.json"
  exit 1
fi
"${QA_LAUNCHER_COMPOSE[@]}" up -d --no-deps --wait --wait-timeout 60 qa-issuer
"${QA_LAUNCHER_COMPOSE[@]}" run --rm -T --no-deps qa-driver
qa_launcher_docker_engine_log
python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
