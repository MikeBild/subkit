#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/lib/launcher.sh"
cd "$root"

verifier=qa/exploratory/package18-recipes/verify-log.py
if [[ ${1:-} == --pinned-mcp ]]; then
  shift
  source "$root/qa/release-pin.sh"
  verifier=qa/exploratory/mcp-integration-inventory/verify-log.py
else
  QA_PIN_ENGINE_IMAGE=mikebild/subkit:13.0.2
fi
journey_dir=${1:?Supply the journey directory}
shift
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$journey_dir" "$1" "$reservation"
dependencies=(qa/lib/staged-http-journey.sh qa/lib/staged_engine.py "$verifier" qa/exploratory/mcp-member-task/client.mjs)
if [[ -f "$QA_JOURNEY_DIR/stage.py" ]]; then dependencies+=("$QA_JOURNEY_DIR/stage.py"); fi
git diff --exit-code HEAD -- "${dependencies[@]}"
sha256sum "${dependencies[@]}" >> "$QA_RESULTS/harness.sha256"

# Keep the original suite image for direct invocation and the selected image for runner jobs.
QA_PIN_ENGINE_IMAGE=${QA_STAGED_ENGINE_IMAGE:-$QA_PIN_ENGINE_IMAGE} QA_DEPLOYMENT_MODE=local_workspace \
  qa_launcher_start_engine --signed-memfd
node "$QA_JOURNEY_DIR/journey.mjs"
python3 "$verifier" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
