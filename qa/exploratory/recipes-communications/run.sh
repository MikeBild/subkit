#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
source_dir="$PWD/qa/exploratory/recipes-communications"
managed=false
if [[ ${1:-} == "${QA_RUNTIME:-}/evidence" ]]; then
  managed=true
  shift
else
  : "${QA_RUN_PARENT:?Set a scratch parent for the isolated run}"
  mkdir -p "$QA_RUN_PARENT"
  export QA_RUNTIME
  QA_RUNTIME=$(mktemp -d "$QA_RUN_PARENT/recipe-communications.XXXXXXXX")
fi
export QA_CHROMIUM=${QA_CHROMIUM_EXECUTABLE:-${QA_CHROMIUM:-/usr/bin/chromium}}
run_id=${QA_RUNTIME##*.}
printf 'Run directory: %s\n' "$QA_RUNTIME"
date -u +%FT%TZ > "$QA_RUNTIME/start"
export GITHUB_OUTPUT="$QA_RUNTIME/release-output"
export QA_RELEASE_TAG=${QA_RELEASE_TAG:-$QA_PIN_TAG}
if [[ -z ${QA_RELEASE:-} ]]; then
  python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
  export QA_RELEASE
  QA_RELEASE=$(sed -n 's/^release=//p' "$GITHUB_OUTPUT")
fi
[[ $(jq -er .tag <<< "$QA_RELEASE") == "$QA_RELEASE_TAG" ]]
python3 qa/lib/subject_version.py >/dev/null
printf '%s\n' "$QA_RELEASE" > "$QA_RUNTIME/release.json"
python3 qa/release.py download docker-compose.yml
if [[ -n "${QA_COMMS_CLI_CACHE:-}" ]]; then
  digest=$(jq -r '.asset_digests["subkit-linux-x64"]' "$QA_RUNTIME/release.json")
  cp "$QA_COMMS_CLI_CACHE" "$QA_RUNTIME/subkit-linux-x64"
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
  printf '%s  %s\n' "${digest#sha256:}" "$QA_RUNTIME/subkit-linux-x64" | sha256sum -c -
else
  python3 qa/release.py download subkit-linux-x64
fi
export QA_RELEASE_CLI="$QA_RUNTIME/subkit-linux-x64" QA_CLI_HOME="$QA_RUNTIME/cli-home"
chmod +x "$QA_RELEASE_CLI"
mkdir -p "$QA_CLI_HOME"
version=$(jq -er .version <<< "$QA_RELEASE")
test "$("$QA_RELEASE_CLI" --version)" = "$version"
product_commit=$(jq -r .product_commit "$QA_RUNTIME/release.json")
gh api "repos/MikeBild/subkit/contents/apps/engine/src/connectors/templates.json?ref=$product_commit" \
  -H 'Accept: application/vnd.github.raw+json' > "$QA_RUNTIME/templates.json"
export SUBKIT_IMAGE SUBKIT_DB_PASSWORD MASTER_KEY SUBKIT_BOOTSTRAP_KEY
SUBKIT_IMAGE=$(jq -r .engine_image "$QA_RUNTIME/release.json")
SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
MASTER_KEY=$(openssl rand -hex 32)
SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_HOST_PORT=${SUBKIT_HOST_PORT:-39073} SUBKIT_DB_PORT=${SUBKIT_DB_PORT:-35473}
export QA_FIXTURE_PORT=${QA_FIXTURE_PORT:-39074} QA_FIXTURE_PATH="$source_dir"
export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT" QA_FIXTURE_BASE="http://127.0.0.1:$QA_FIXTURE_PORT"
export QA_EVIDENCE="$QA_RUNTIME/evidence/cases.jsonl"
mkdir -p "$QA_RUNTIME/evidence"
project=${QA_PROJECT:-subkit-qa-comms-${run_id,,}}
compose=(docker compose -p "$project" -f "$QA_RUNTIME/docker-compose.yml" -f "$source_dir/compose.yml")
cleanup() {
  "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$QA_RUNTIME/evidence/containers.jsonl" || true
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
    python3 qa/evidence.py events > "$QA_RUNTIME/evidence/engine.jsonl" || true
  source qa/provider-suites/compose-teardown.sh
  qa_provider_compose_teardown "$project" "$QA_RUNTIME/evidence/teardown.json" "${compose[@]}"
  [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || exit 1
  rm -f "$QA_RUNTIME/key"
  date -u +%FT%TZ > "$QA_RUNTIME/end"
}
trap cleanup EXIT
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up --detach --wait --wait-timeout 180
engine_id=$("${compose[@]}" ps -q engine)
actual=$(docker inspect "$engine_id" --format '{{.Image}}')
test "$actual" = "$(jq -r .engine_config_digest "$QA_RUNTIME/release.json")"
printf '%s\n' "$actual" > "$QA_RUNTIME/evidence/observed-engine-config-digest"
node qa/smoke.mjs bootstrap cockpit
export SUBKIT_API_KEY
SUBKIT_API_KEY=$(<"$QA_RUNTIME/key")
rm "$QA_RUNTIME/key"
node "$source_dir/catalog.mjs" "$QA_RUNTIME/templates.json" "$QA_RUNTIME/evidence/catalog-parity.json"
if [[ "$managed" == true ]]; then
  set -- room revise react email analytics email-templates email-template-send
elif [[ $# -eq 0 ]]; then
  set -- room revise react email analytics chat
fi
result=0
node "$source_dir/run.mjs" "$@" || result=$?
if [[ "$managed" == true && -s "$QA_EVIDENCE" ]]; then
  cp "$QA_RUNTIME/release.json" "$QA_RUNTIME/evidence/release.json"
  python3 qa/cloud/operational_receipt.py recipes-communications "$QA_EVIDENCE" "$QA_RELEASE_TAG" >"$QA_RUNTIME/evidence/spec-results.json"
  # The runner blocks incomplete observations based on this receipt.
  exit 0
fi
exit "$result"
