#!/usr/bin/env bash
# QA-14476 and QA-14480 black-box desktop chat journeys on the Engine of the release pin (qa/lib/launcher.sh) with
# the real SubKit Desktop runner bundle of the subject's assets (subkit-desktop-runner.cjs):
#   bash qa/desktop-chat-blackbox/local.sh <evidence directory>
# A receipt suite: it writes cases.json (one verdict per journey) and teardown.json. The real runner
# talks to the Engine on its own, so the launcher's request-by-request Engine-log check does not apply;
# every effect is read back through the model endpoint's recorded requests and SQL instead.
# Exits 77 with blocked verdicts when PostgreSQL or the runner asset is unavailable.
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"
evidence=${1:?Supply an evidence directory}
mkdir -p "$evidence"
rm -f "$evidence/cases.json"
# The release pin is the reservation: this suite runs every case against the pinned subject.
reservation="$evidence/reservation.json"
jq -n --arg commit "$QA_PIN_COMMIT" --arg tag "$QA_PIN_TAG" '{producer:"desktop-chat-blackbox",release:{commit:$commit,tag:$tag}}' > "$reservation"
qa_launcher_begin "$root/qa/desktop-chat-blackbox" "$evidence" "$reservation"
export QA_ONLY="${QA_ONLY:-desktop-chat-opens-public-website-with-no-allowed-sites desktop-private-address-refused-without-ask desktop-chat-names-desktop-offline desktop-chat-payment-still-waits-for-owner}"
sha256sum "$QA_JOURNEY_DIR"/{cases.mjs,browser-cases.mjs,model.mjs,runner-host.mjs,fake-agent-browser.mjs} "$root/qa/mcp/qa14473/database-ready.mjs" >> "$QA_RESULTS/harness.sha256"
block() {
  jq -n --arg ids "$QA_ONLY" --arg reason "$1" \
    '{cases:[($ids | split(" ")[]) | {id:.,status:"blocked",actual:$reason}]}' > "$QA_RESULTS/cases.json"
  exit 77
}
# The device's heartbeat is read back over SQL, so this suite needs a PostgreSQL it can reach itself.
if [[ -z "${QA_EXTERNAL_DATABASE_URL:-}" ]] && ! (docker info >/dev/null 2>&1 && docker compose version >/dev/null 2>&1); then
  block 'PostgreSQL is unavailable: configure QA_EXTERNAL_DATABASE_URL or provide a working Docker Compose environment.'
fi
if [[ -n "${QA_EXTERNAL_DATABASE_URL:-}" ]] && ! bun "$root/qa/mcp/qa14473/database-ready.mjs" >/dev/null 2>&1; then
  block 'PostgreSQL is unavailable: the configured external database did not complete a readiness query.'
fi
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"
# The runner bundle the Desktop app forks as its utility process, verified against the signed digest.
export QA_RELEASE
QA_RELEASE=$(jq -c . "$QA_RESULTS/release.json")
if ! python3 qa/release.py download subkit-desktop-runner.cjs >"$QA_RUNTIME/runner-download.log" 2>&1; then
  block "The subject has no SubKit Desktop runner asset (subkit-desktop-runner.cjs) for $QA_PIN_TAG: $(tail -n 1 "$QA_RUNTIME/runner-download.log" | cut -c1-200)"
fi
sha256sum "$QA_RUNTIME/subkit-desktop-runner.cjs" | cut -d ' ' -f1 > "$QA_RESULTS/desktop-runner.sha256"
qa_launcher_start_engine
bun "$QA_JOURNEY_DIR/journey.mjs" "$QA_RUNTIME/subkit-desktop-runner.cjs"
if jq -e 'any(.cases[]; .status == "blocked")' "$QA_RESULTS/cases.json" >/dev/null; then
  exit 77
fi
