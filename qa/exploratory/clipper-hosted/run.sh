#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
test "${GITHUB_ACTIONS:-}" = true
test "${RUNNER_ENVIRONMENT:-}" = github-hosted
test "${RUNNER_OS:-}" = Linux
tag=$QA_PIN_TAG
runtime=$(mktemp -d)
export QA_RUNTIME="$runtime" QA_EVIDENCE="$PWD/evidence/clipper-hosted"
mkdir -p "$QA_EVIDENCE" "$runtime/extension"
project="subkit-clipper-hosted-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml")
cleanup() {
  local rc=$?
  trap - EXIT
  if [ -f "$runtime/evidence/docker-compose.yml" ]; then
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
      python3 qa/evidence.py events > "$QA_EVIDENCE/engine-events.jsonl" || true
    source qa/provider-suites/compose-teardown.sh
    qa_provider_compose_teardown "$project" "$QA_EVIDENCE/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || rc=1
  fi
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    {
      echo '### Clipper journey receipt'
      if [ -s "$QA_EVIDENCE/receipts.json" ]; then
        jq -r '"- Status: " + .status, "- Stage: " + .stage, (.results[] | "- " + .goal + ": " + .status)' "$QA_EVIDENCE/receipts.json"
      else
        echo '- Harness stopped before browser receipt'
      fi
    } >> "$GITHUB_STEP_SUMMARY"
  fi
  rm -rf "$runtime"
  exit "$rc"
}
trap cleanup EXIT
GITHUB_OUTPUT="$runtime/resolve-output" python3 qa/release.py resolve-tag "$tag"
archive="$runtime/subkit-clipper.zip"
curl -fsSL --retry 3 --max-time 90 "https://github.com/MikeBild/subkit/releases/download/$tag/subkit-clipper.zip" -o "$archive"
digest=$(jq -er '.asset_digests["subkit-clipper.zip"]' "$runtime/evidence/release.json")
printf '%s  %s\n' "${digest#sha256:}" "$archive" | sha256sum -c -
unzip -q "$archive" -d "$runtime/extension"
cp "$runtime/evidence/"{release.json,SHA256SUMS,SHA256SUMS.sig} "$QA_EVIDENCE/"
sha256sum "$archive" | awk '{print $1, " subkit-clipper.zip"}' >"$QA_EVIDENCE/loaded-archive.txt"
export SUBKIT_IMAGE SUBKIT_HOST_PORT=18085 SUBKIT_DB_PORT=15438 BIND_ADDRESS=127.0.0.1
SUBKIT_IMAGE=$(jq -r .engine_image "$runtime/evidence/release.json")
export QA_BASE=http://127.0.0.1:$SUBKIT_HOST_PORT
export SUBKIT_BOOTSTRAP_KEY="$(openssl rand -hex 32)"
export SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
export MASTER_KEY="$(openssl rand -hex 32)"
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180 >"$runtime/compose.log" 2>&1
engine=$("${compose[@]}" ps -q engine)
docker inspect --format '{{.Config.Image}} {{.Image}}' "$engine" >"$QA_EVIDENCE/running-engine.txt"
docker exec "$engine" sha256sum /usr/local/bin/engine.bin >>"$QA_EVIDENCE/running-engine.txt"
grep -F "$(awk '$2=="engine_linux_x64"{print $1}' "$runtime/evidence/SHA256SUMS")" "$QA_EVIDENCE/running-engine.txt"
curl -fsS "$QA_BASE/ready" >/dev/null
journey_exit=0
node qa/exploratory/clipper-hosted/journey.mjs || journey_exit=$?
# Evidence quality rule 1: a timestamped Engine log with route, status and
# execution correlation fields, matched against every claimed operation.
"${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
  python3 qa/cloud/audit-engine-evidence.py >"$QA_EVIDENCE/engine.jsonl"
python3 qa/exploratory/clipper-hosted/check-engine-log.py "$QA_EVIDENCE/engine.jsonl" \
  "$QA_EVIDENCE/receipts.json" "$QA_EVIDENCE/engine-evidence-check.json" || journey_exit=1
exit "$journey_exit"
