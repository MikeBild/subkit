#!/usr/bin/env bash
# Bulk-retestable launcher (QA-10, features/QA-10-1330-mcp-stdio/design.md) on the shared helper qa/lib/launcher.sh: signed Engine
# of the pinned release, journey.mjs with the stdio fixture qa/lib/fixtures/env-dump-mcp.mjs, Engine-log check qa/lib/verify-log.py.
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$(dirname "${BASH_SOURCE[0]}")" "$1" "$reservation"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
cp qa/lib/fixtures/env-dump-mcp.mjs "$QA_RUNTIME/env-dump-mcp.mjs"
qa_launcher_start_engine
node "$QA_JOURNEY_DIR/journey.mjs"
python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
jq -c 'select(.action == "request.completed" and (.path | test("/v1/connectors(/[^/]+)?$")))' \
  "$QA_RESULTS/engine.jsonl" > "$QA_RESULTS/public-engine.jsonl"
