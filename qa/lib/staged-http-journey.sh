#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/lib/launcher.sh"
cd "$root"

journey_dir=${1:?Supply the journey directory}
shift
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$journey_dir" "$1" "$reservation"
dependencies=(qa/lib/staged-http-journey.sh "$QA_JOURNEY_DIR/stage.py" qa/lib/staged_engine.py qa/exploratory/package18-recipes/verify-log.py qa/exploratory/mcp-member-task/client.mjs)
git diff --exit-code HEAD -- "${dependencies[@]}"
sha256sum "${dependencies[@]}" >> "$QA_RESULTS/harness.sha256"

# Direct invocations default to the original release; stage.py supplies the runner-selected image.
QA_PIN_ENGINE_IMAGE=${QA_STAGED_ENGINE_IMAGE:-mikebild/subkit:13.0.2} QA_DEPLOYMENT_MODE=local_workspace \
  qa_launcher_start_engine --signed-memfd
node "$QA_JOURNEY_DIR/journey.mjs"
python3 qa/exploratory/package18-recipes/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
