#!/usr/bin/env bash
# Bulk-retestable launcher (QA-10, features/QA-10-1330-mcp-stdio/design.md) on the shared helper qa/lib/launcher.sh: signed Engine
# of the pinned release as a multi-user engine (SUBKIT_DEPLOYMENT_MODE=server), journey.mjs with the stdio fixture qa/lib/fixtures/env-dump-mcp.mjs, Engine-log check qa/lib/verify-log.py.
# Object storage (qa/lib/object-store.sh): the release's Compose MinIO on runners with Docker, or
# QA_EXTERNAL_OBJECT_STORAGE_* (an S3-compatible bucket) in jobs without Docker.
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$(dirname "${BASH_SOURCE[0]}")" "$1" "$reservation"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
QA_DEPLOYMENT_MODE=server qa_launcher_start_engine --allow-mock
node "$QA_JOURNEY_DIR/journey.mjs"
python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
