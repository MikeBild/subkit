#!/usr/bin/env bash
# Bulk-retestable launcher (QA-9, features/QA-9-1330-local-connectors-api/design.md) on the shared helper qa/lib/launcher.sh: signed Engine
# of the pinned release, journey.mjs with its fixture services, Engine-log check qa/lib/verify-log.py.
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$(dirname "${BASH_SOURCE[0]}")" "$1" "$reservation"
QA_FIXTURE_NETWORK="$QA_LAUNCHER_PROJECT-fixture"
QA_FIXTURE_NETWORK_CREATED=
qa_fixture_network_down() {
  local removed=true
  if [[ -n "$QA_FIXTURE_NETWORK_CREATED" ]]; then
    docker network rm "$QA_FIXTURE_NETWORK" >/dev/null || removed=false
  fi
  printf '{"fixture_network_created":%s,"fixture_network_removed":%s}\n' \
    "$([[ -n "$QA_FIXTURE_NETWORK_CREATED" ]] && echo true || echo false)" "$removed" > "$QA_RESULTS/fixture-network-teardown.json"
  qa_launcher_cleanup
  [[ $removed == true ]]
}
trap qa_fixture_network_down EXIT
docker network create --driver bridge --subnet 203.0.113.0/24 --gateway 203.0.113.1 "$QA_FIXTURE_NETWORK" >/dev/null
QA_FIXTURE_NETWORK_CREATED=1
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
qa_launcher_start_engine
node "$QA_JOURNEY_DIR/journey.mjs"
python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
