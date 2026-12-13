#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"

reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/exploratory/package18-recipes" "$1" "$reservation"
inputs=("$QA_JOURNEY_DIR"/{fixture.mjs,verify-log.py,round-three.mjs,round-four.mjs})
git diff --exit-code HEAD -- "${inputs[@]}"
sha256sum "${inputs[@]}" >> "$QA_RESULTS/harness.sha256"
export QA_ZONE_TOKEN
QA_ZONE_TOKEN=$(openssl rand -hex 32)

export QA_RELEASE_CACHE="$PWD/../package18-asset-cache"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT" --legacy-bulk-reservation
QA_DEPLOYMENT_MODE=local_workspace qa_launcher_start_engine --resolved-cache
# Let the fixture bind a free loopback port and publish it when listening.
port_file="$QA_RUNTIME/fixture-port"
QA_FIXTURE_HOST=127.0.0.1 QA_FIXTURE_PORT=0 QA_FIXTURE_PORT_FILE="$port_file" \
  node "$QA_JOURNEY_DIR/fixture.mjs" > "$QA_RUNTIME/fixture.raw" 2>&1 &
QA_FIXTURE_PID=$!
for _ in {1..40}; do
  [[ ! -s "$port_file" ]] || break
  kill -0 "$QA_FIXTURE_PID"
  sleep 0.25
done
read -r fixture_port < "$port_file"
export QA_RECEIVER="http://127.0.0.1:$fixture_port"
export QA_FIXTURE_ORIGIN="$QA_RECEIVER"
curl -fsS "$QA_RECEIVER/state" >/dev/null
if [[ $QA_RECIPE_MODE == filing-retry ]]; then
  qa_launcher_prepare_cli
fi
node "$QA_JOURNEY_DIR/journey.mjs"
python3 "$QA_JOURNEY_DIR/verify-log.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
