#!/usr/bin/env bash
# Bulk-retestable launcher (QA-9, features/QA-9-1330-local-connectors-api/design.md) on the shared helper qa/lib/launcher.sh: signed Engine
# of the pinned release, journey.mjs with its loopback fixture services, Engine-log check qa/lib/verify-log.py.
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$(dirname "${BASH_SOURCE[0]}")" "$1" "$reservation"
git diff --exit-code HEAD -- qa/lib/functional-connector-consent.mjs
sha256sum "$QA_JOURNEY_DIR/callback_page.py" qa/lib/functional-connector-consent.mjs >> "$QA_RESULTS/harness.sha256"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
# The remote MCP fixture speaks HTTPS; the Engine trusts its run-local CA from startup.
node "$QA_JOURNEY_DIR/journey.mjs" --prepare-tls
export QA_ENGINE_EXTRA_CA_CERTS="$QA_RUNTIME/remote-ca.pem"
qa_launcher_start_engine
node "$QA_JOURNEY_DIR/journey.mjs"
python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
