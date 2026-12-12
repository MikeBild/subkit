#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/cli/selected-note-review" "$1" "$reservation"
sha256sum "$QA_JOURNEY_DIR/review.mjs" >> "$QA_RESULTS/harness.sha256"
# A missing database is an environment block, before any subject is copied or started.
if [[ -z "${QA_EXTERNAL_DATABASE_URL:-}" ]] && ! (docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1); then
  jq -n --arg id 'chat-cli-starts-review-of-selected-same-category-notes' \
    --arg reason 'PostgreSQL is unavailable: configure QA_EXTERNAL_DATABASE_URL or provide a working Docker Compose environment.' \
    '{status:"blocked",attempts:[{id:$id,status:"blocked",reason:$reason}]}' > "$QA_RESULTS/result.json"
  exit 77
fi
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
QA_DEPLOYMENT_MODE=server qa_launcher_start_engine --allow-mock --mock-provider
qa_launcher_prepare_cli
node "$QA_JOURNEY_DIR/journey.mjs"

python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
