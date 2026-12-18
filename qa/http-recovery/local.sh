#!/usr/bin/env bash
set -euo pipefail
root=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
export QA_RECOVERY_DRIVER=${1:?driver required}
output=$(realpath -m "${2:?evidence directory required}")
case "$QA_RECOVERY_DRIVER" in
  operator-caller-turn-conflict) export QA_RECOVERY_ID=api-caller-keeps-active-turn-after-second-key-conflict ;;
  operator-replay-after-crash) export QA_RECOVERY_ID=api-caller-replays-accepted-execution-after-lost-response-and-engine-crash ;;
  operator-caller-unit-after-cancel) export QA_RECOVERY_ID=api-caller-reuses-budgeted-unit-after-cancellation-request ;;
  *) exit 2 ;;
esac
mkdir -p "$output"
rm -f "$output/spec-results.json" "$output/teardown.json"
blocked() {
  python3 - "$output" "$QA_RECOVERY_ID" "$1" <<'PY'
import json,sys
path,id,reason=sys.argv[1:]
with open(path+'/spec-results.json','w') as f: json.dump({'cases':[{'id':id,'status':'blocked','reason':reason}]},f)
with open(path+'/teardown.json','w') as f: json.dump({'database_started':False},f)
PY
  exit 77
}
for dependency in node jq curl openssl sha256sum; do
  command -v "$dependency" >/dev/null 2>&1 || blocked "Missing required executable: $dependency"
done
docker=${QA_RECOVERY_DOCKER:-docker}
"$docker" info >/dev/null 2>&1 && "$docker" compose version >/dev/null 2>&1 || blocked 'Docker with Compose is required for the isolated signed-release fixture.'
export QA_CHROMIUM=${QA_CHROMIUM_EXECUTABLE:-${QA_CHROMIUM:-/usr/bin/chromium}}
node --input-type=module -e 'const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE ?? "playwright"); const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM}); await browser.close();' || blocked 'Chromium and Playwright are required for synthetic operator approval.'
source "$root/qa/release-pin.sh"
# Keep the selected subject's complete metadata, including its CLI version.
if [[ -z "${QA_RELEASE:-}" ]]; then
  QA_RELEASE=$(jq -c --arg version "$QA_PIN_VERSION" '. + {version: $version}' <<<"$QA_PIN_RELEASE_JSON")
fi
export QA_RELEASE
# Each invocation has a fresh child evidence directory; old receipts cannot prove this run.
child=$(mktemp -d "$output/$QA_RECOVERY_ID.XXXXXX")
status=0
bash "$root/qa/exploratory/$QA_RECOVERY_DRIVER/run.sh" "$child" || status=$?
for file in spec-results.json teardown.json release.json; do
  if [[ -f "$child/$file" ]]; then cp "$child/$file" "$output/$file"; fi
done
if [[ ! -f "$output/spec-results.json" ]]; then
  python3 - "$output" "$QA_RECOVERY_ID" "$status" <<'PY'
import json,sys
with open(sys.argv[1]+'/spec-results.json','w') as f:
    json.dump({'cases':[{'id':sys.argv[2],'status':'inconclusive','actual':'Launcher ended before observations; exit '+sys.argv[3]}]},f)
PY
fi
exit "$status"
