#!/usr/bin/env bash
# Runs one statement or appointment decision journey, or the baseline Berlin booking cutoff, as a
# receipt suite:
#   bash qa/business-data/decisions.sh <journey-id> <evidence-directory>
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
export QA_BUSINESS_ONLY=${1:?journey id required}
output=$(realpath -m "${2:?evidence directory required}")
# The decision journeys run in run.sh's decisions mode; the Berlin cutoff is a baseline goal of its default mode.
case "$QA_BUSINESS_ONLY" in
  appointment-rebook-dst-gap|appointment-select-later-dst-fold) mode=(decisions) ;;
  berlin-booking-cutoff) mode=(); export QA_BUSINESS_DECISIONS=0 QA_BUSINESS_BATCH=0 QA_BUSINESS_DELIVERY=0 ;;
  *) exit 2 ;;
esac
mkdir -p "$output"
rm -f "$output/spec-results.json" "$output/teardown.json"
blocked() {
  python3 - "$output" "$QA_BUSINESS_ONLY" "$1" <<'PY'
import json,sys
path,id,reason=sys.argv[1:]
with open(path+'/spec-results.json','w') as f: json.dump({'cases':[{'id':id,'status':'blocked','reason':reason}]},f)
with open(path+'/teardown.json','w') as f: json.dump({'database_started':False},f)
PY
  exit 77
}
for dependency in node jq curl openssl sha256sum python3; do
  command -v "$dependency" >/dev/null 2>&1 || blocked "Missing required executable: $dependency"
done
docker=${QA_BUSINESS_DOCKER:-docker}
"$docker" info >/dev/null 2>&1 && "$docker" compose version >/dev/null 2>&1 || blocked 'Docker with Compose is required for the isolated signed-release fixture.'
export QA_CHROMIUM_EXECUTABLE=${QA_CHROMIUM_EXECUTABLE:-/usr/bin/chromium}
(cd "$root/qa" && node --input-type=module -e 'const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE ?? "playwright"); const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE}); await browser.close();') \
  || blocked 'Chromium and Playwright are required for the Cockpit approval.'
if [[ -z "${QA_RELEASE:-}" ]]; then
  source "$root/qa/release-pin.sh"
  QA_RELEASE=$(jq -c --arg version "$QA_PIN_VERSION" '. + {version: $version}' <<<"$QA_PIN_RELEASE_JSON")
fi
export QA_RELEASE
# Each invocation has a fresh child evidence directory; old receipts cannot prove this run.
child=$(mktemp -d "$output/$QA_BUSINESS_ONLY.XXXXXX")
status=0
bash "$root/qa/business-data/run.sh" "${mode[@]}" "$child" || status=$?
for file in spec-results.json result.json release.json release-verification.json teardown.json; do
  if [[ -f "$child/$file" ]]; then cp "$child/$file" "$output/$file"; fi
done
if [[ ! -f "$output/spec-results.json" && "$status" == 77 ]]; then
  blocked "The business-data harness reported an unusable environment (exit 77)."
fi
if [[ ! -f "$output/spec-results.json" ]]; then
  python3 - "$output" "$QA_BUSINESS_ONLY" "$status" <<'PY'
import json,sys
with open(sys.argv[1]+'/spec-results.json','w') as f:
    json.dump({'cases':[{'id':sys.argv[2],'status':'inconclusive','actual':'Harness ended before observations; exit '+sys.argv[3]}]},f)
PY
fi
exit "$status"
