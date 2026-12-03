#!/usr/bin/env bash
# QA-11 AC-3. The journey owns the loopback fixture servers for the duration of one chat.
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$(dirname "${BASH_SOURCE[0]}")" "$1" "$reservation"
extra=("$QA_JOURNEY_DIR"/{model,decide}.mjs qa/lib/{local-fixture,local-oauth}.mjs qa/exploratory/mcp-member-task/client.mjs "$QA_JOURNEY_DIR/verify-log.py")
git diff --exit-code HEAD -- "${extra[@]}"
git ls-files --error-unmatch -- "$QA_JOURNEY_DIR"/{local.sh,journey.mjs} "${extra[@]}" >/dev/null
sha256sum "${extra[@]}" >> "$QA_RESULTS/harness.sha256"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
qa_launcher_start_engine
node "$QA_JOURNEY_DIR/journey.mjs"
python3 "$QA_JOURNEY_DIR/verify-log.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
