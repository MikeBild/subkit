#!/usr/bin/env bash
# Bulk-retestable launcher (QA-9 J10, features/QA-9-1330-local-connectors-api/design.md) on the shared helper
# qa/lib/launcher.sh: the pinned Engine image in the release's own Compose stack (engine with
# extra_hosts host.docker.internal:host-gateway), journey.mjs with its fixture services on the Docker host,
# Engine-log check qa/lib/verify-log.py. Needs Docker: runs on the hosted Linux bulk runner
# (journeys.yml) only; a sofakit factory job has no Docker and cannot run it.
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$(dirname "${BASH_SOURCE[0]}")" "$1" "$reservation"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
SUBKIT_ALLOW_MOCK=1 qa_launcher_start_docker_engine
node "$QA_JOURNEY_DIR/journey.mjs"
qa_launcher_docker_engine_log
python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
