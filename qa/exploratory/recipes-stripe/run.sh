#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]]
root="$(cd "$(dirname "$0")" && pwd)"
output=$(realpath -m "${1:?Supply an empty output directory}"); mkdir -p "$output"; test -z "$(ls -A "$output")"
: "${QA_RELEASE:?runner must supply resolved release metadata}"
export QA_RUNTIME=$(mktemp -d "${TMPDIR:-/tmp}/subkit-recipes.XXXXXXXX")
trap 'rm -rf -- "$QA_RUNTIME"' EXIT
export CHROMIUM_BIN="${CHROMIUM_BIN:-${QA_CHROMIUM_EXECUTABLE:-/usr/bin/chromium}}"
project="qa-stripe-${QA_RUNTIME##*.}"
project=${project,,}
compose=(docker compose -p "$project" -f "$QA_RUNTIME/docker-compose.yml" -f "$root/compose.yml")
mkdir -p "$QA_RUNTIME/evidence" "$QA_RUNTIME/home"
start=$SECONDS
stage=release
failure=""
# Every early exit names its stage, line and command in the evidence instead of only an exit code.
trap 'failure=${failure:-"stage $stage: line $LINENO: $BASH_COMMAND exited $?"}' ERR
fail() { failure="stage $stage: $*"; exit 1; }
cleanup() {
  local code=$? teardown=0 remaining=0
  if [[ -f "$QA_RUNTIME/docker-compose.yml" ]]; then
    "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$QA_RUNTIME/evidence/containers.jsonl" || true
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events |
      jq -c 'select((.module // "") | test("connector|execution|audit|config"))' > "$QA_RUNTIME/evidence/engine-events.jsonl" || true
    "${compose[@]}" down --volumes --remove-orphans >/dev/null || teardown=$?
    remaining=$( { docker ps -aq --filter "label=com.docker.compose.project=$project";
      docker volume ls -q --filter "label=com.docker.compose.project=$project";
      docker network ls -q --filter "label=com.docker.compose.project=$project"; } | wc -l)
  fi
  rm -f "$QA_RUNTIME/key"
  if (( code )) && [[ -z $failure ]]; then failure="stage $stage: exited $code"; fi
  [[ -z $failure ]] || printf 'Stripe recipes launcher failed: %s\n' "$failure" >&2
  jq -n --arg stage "$stage" --argjson code "$code" --argjson teardown "$teardown" \
    --argjson remaining "$remaining" --argjson wall "$((SECONDS-start))" --arg error "$failure" \
    '{stage:$stage,exit_code:$code,teardown_exit:$teardown,remaining_resources:$remaining,wall_seconds:$wall}
      + (if $error == "" then {} else {error:$error} end)' > "$QA_RUNTIME/evidence/runner.json"
  rm -f "$QA_RUNTIME/evidence/spec-results.json"
  if [[ -f "$QA_RUNTIME/evidence/result.json" ]] &&
    python3 "$root/receipt-v2.py" "$QA_RUNTIME/evidence/result.json" "${QA_RELEASE_TAG:-}" >"$QA_RUNTIME/evidence/spec-results.partial"; then
    mv "$QA_RUNTIME/evidence/spec-results.partial" "$QA_RUNTIME/evidence/spec-results.json"
  fi
  rm -f "$QA_RUNTIME/evidence/spec-results.partial"
  cp -a "$QA_RUNTIME/evidence/." "$output/" 2>/dev/null || true
  printf '{"compose_down_exit":%d,"remaining_project_resources":%d}\n' "$teardown" "$remaining" > "$output/teardown.json"
  printf 'Evidence directory %s\n' "$output"
  rm -rf -- "$QA_RUNTIME"
  if (( teardown || remaining )); then exit 1; fi
}
trap cleanup EXIT
QA_RELEASE_TAG=$(jq -er .tag <<< "$QA_RELEASE") || fail "the subject names no release tag"
export QA_RELEASE_TAG
GITHUB_OUTPUT="$QA_RUNTIME/release-output" python3 qa/release.py resolve ||
  fail "qa/release.py resolve could not resolve $QA_RELEASE_TAG"
python3 - "$QA_RUNTIME/release-output" <<'RELEASE' || fail "release provenance of $QA_RELEASE_TAG differs from the runner subject"
import json
import os
from pathlib import Path
import sys

resolved = next(line.removeprefix("release=") for line in Path(sys.argv[1]).read_text().splitlines()
                if line.startswith("release="))
if json.loads(resolved) != json.loads(os.environ["QA_RELEASE"]):
    raise SystemExit("Stripe suite release provenance differs from the signed runner release")
RELEASE
# A main subject is tagged v<version>-main.<sha>; its CLI and engine print the plain version.
version=$(jq -er .version <<< "$QA_RELEASE") || fail "the subject names no version"
export SUBKIT_IMAGE=$(jq -r .engine_image <<< "$QA_RELEASE")
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
export BIND_ADDRESS=127.0.0.1
read -r SUBKIT_HOST_PORT SUBKIT_DB_PORT FIXTURE_PORT < <(python3 -c 'import socket; sockets=[socket.socket() for _ in range(3)]; [s.bind(("127.0.0.1",0)) for s in sockets]; print(*(s.getsockname()[1] for s in sockets))')
export SUBKIT_HOST_PORT SUBKIT_DB_PORT FIXTURE_PORT
export FIXTURE_SOURCE="$root/fixture.mjs"
export QA_FIXTURE_BASE="http://127.0.0.1:$FIXTURE_PORT"
export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT"
bash qa/release.sh docker-compose.yml
bash qa/release.sh subkit-linux-x64
chmod +x "$QA_RUNTIME/subkit-linux-x64"
export SUBKIT_CLI="$QA_RUNTIME/subkit-linux-x64"
cli_version=$("$SUBKIT_CLI" --version)
[[ $cli_version == "$version" ]] || fail "CLI version $cli_version differs from the subject version $version"
stage=compose
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180
engine=$("${compose[@]}" ps -q engine)
actual=$(docker inspect --format '{{.Image}}' "$engine")
expected=$(bash qa/lib/subject-engine-image.sh) || fail "the subject engine image identity cannot be determined"
[[ $actual == "$expected" ]] || fail "running engine image $actual differs from the subject engine image $expected"
manifest=$(docker inspect --format '{{.Config.Image}}' "$engine")
[[ $manifest == "$SUBKIT_IMAGE" ]] || fail "running engine image name $manifest differs from $SUBKIT_IMAGE"
engine_version=$("${compose[@]}" exec -T engine /usr/local/bin/engine.bin --version)
[[ $engine_version == *"$version"* ]] || fail "engine version '$engine_version' does not report the subject version $version"
jq -n --arg cli "$("$SUBKIT_CLI" --version)" --arg engine "$engine_version" \
  --arg image "$manifest" --arg config "$actual" --arg cli_sha256 "$(sha256sum "$SUBKIT_CLI" | cut -d' ' -f1)" \
  --arg product_revision "$(jq -r .product_commit <<< "$QA_RELEASE")" \
  --arg architecture "$(uname -sm)" \
  '{cli:$cli,engine:$engine,image:$image,config_digest:$config,cli_sha256:$cli_sha256,product_revision:$product_revision,architecture:$architecture}' > "$QA_RUNTIME/evidence/release.json"
stage=bootstrap
node qa/smoke.mjs bootstrap cockpit
export SUBKIT_API_KEY=$(cat "$QA_RUNTIME/key")
rm "$QA_RUNTIME/key"
stage=journey
HOME="$QA_RUNTIME/home" SUBKIT_ENGINE_URL="$QA_BASE" NO_COLOR=1 NO_UPDATE_CHECK=1 \
  "$SUBKIT_CLI" settings set egress.mode '"permissive"' --json > /dev/null
node "$root/journey.mjs"
