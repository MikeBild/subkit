#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
source "$root/qa/release-pin.sh"
source "$root/qa/lib/launcher.sh"

reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$root/qa/exploratory/clipper-desktop-http" "$1" "$reservation"
verifier=qa/exploratory/package18-recipes/verify-log.py
fixture="$QA_JOURNEY_DIR/handover.pdf"
git diff --exit-code HEAD -- "$verifier" "$fixture"
sha256sum "$verifier" "$fixture" >> "$QA_RESULTS/harness.sha256"

export QA_RELEASE_CACHE="$PWD/../package18-asset-cache"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT" --legacy-bulk-reservation
QA_DEPLOYMENT_MODE=local_workspace qa_launcher_start_engine --resolved-cache
curl -fsSL --retry 2 https://github.com/MikeBild/subkit/releases/download/${QA_PIN_TAG}/subkit-clipper.zip -o "$QA_RUNTIME/clipper-release.zip"
clipper_digest=$(jq -er '.asset_digests["subkit-clipper.zip"] | sub("^sha256:"; "")' "$QA_RESULTS/release.json")
printf "%s  %s\n" "$clipper_digest" "$QA_RUNTIME/clipper-release.zip" | sha256sum -c -
node "$QA_JOURNEY_DIR/journey.mjs"
python3 "$verifier" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
