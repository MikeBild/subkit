#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]]
root="$(cd "$(dirname "$0")" && pwd)"
output=$(realpath -m "${1:?Supply an empty output directory}"); mkdir -p "$output"; test -z "$(ls -A "$output")"
: "${QA_RELEASE:?runner must supply resolved release metadata}"
export QA_RUNTIME=$(mktemp -d "${TMPDIR:-/tmp}/subkit-recipes.XXXXXXXX")
trap 'rm -rf -- "$QA_RUNTIME"' EXIT
export QA_RELEASE_TAG=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["tag"])' "$QA_RELEASE")
GITHUB_OUTPUT="$QA_RUNTIME/release-output" python3 qa/release.py resolve
python3 - "$QA_RUNTIME/release-output" <<'RELEASE'
import json
import os
from pathlib import Path
import sys

resolved = next(line.removeprefix("release=") for line in Path(sys.argv[1]).read_text().splitlines()
                if line.startswith("release="))
if json.loads(resolved) != json.loads(os.environ["QA_RELEASE"]):
    raise SystemExit("Google Chat suite release provenance differs from the signed runner release")
RELEASE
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
project="qa-google-chat-setup-${QA_RUNTIME##*.}"
project=${project,,}
compose=(docker compose -p "$project" -f "$QA_RUNTIME/docker-compose.yml" -f "$root/compose.yml")
mkdir -p "$QA_RUNTIME/evidence" "$QA_RUNTIME/home"
start=$SECONDS
stage=release
cleanup() {
  local code=$? teardown=0 containers=0 volumes=0 networks=0 inventory verified=false
  local filter="label=com.docker.compose.project=$project"
  if [[ -f "$QA_RUNTIME/docker-compose.yml" ]]; then
    "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$QA_RUNTIME/evidence/containers.jsonl" || true
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
      python3 qa/evidence.py events > "$QA_RUNTIME/evidence/engine-events.jsonl" || true
    "${compose[@]}" down --volumes --remove-orphans >/dev/null || teardown=$?
  fi
  if inventory=$(docker ps -aq --filter "$filter"); then
    containers=$(grep -c . <<< "$inventory" || true)
    if inventory=$(docker volume ls -q --filter "$filter"); then
      volumes=$(grep -c . <<< "$inventory" || true)
      if inventory=$(docker network ls -q --filter "$filter"); then
        networks=$(grep -c . <<< "$inventory" || true)
        verified=true
      fi
    fi
  fi
  jq -n --argjson exit "$teardown" --argjson verified "$verified" \
    --argjson containers "$containers" --argjson volumes "$volumes" --argjson networks "$networks" \
    '{compose_down_exit:$exit,cleanup_verified:$verified,
      remaining_project_resources:($containers+$volumes+$networks),
      remaining:{containers:$containers,volumes:$volumes,networks:$networks}}' > "$output/teardown.json"
  cp -a "$QA_RUNTIME/evidence/." "$output/"
  rm -rf -- "$QA_RUNTIME"
  if [[ $verified != true ]] || (( teardown || containers || volumes || networks )); then exit 1; fi
  return "$code"
}
trap cleanup EXIT
bash qa/release.sh docker-compose.yml
bash qa/release.sh subkit-linux-x64
chmod +x "$QA_RUNTIME/subkit-linux-x64"
export SUBKIT_CLI="$QA_RUNTIME/subkit-linux-x64"
[[ $("$SUBKIT_CLI" --version) == ${QA_RELEASE_TAG#v} ]]
stage=compose
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180
engine=$("${compose[@]}" ps -q engine)
actual=$(docker inspect --format '{{.Image}}' "$engine")
expected=$(jq -r .engine_config_digest <<< "$QA_RELEASE")
[[ $actual == "$expected" ]]
manifest=$(docker inspect --format '{{.Config.Image}}' "$engine")
[[ $manifest == "$SUBKIT_IMAGE" ]]
engine_version=$("${compose[@]}" exec -T engine /usr/local/bin/engine.bin --version)
[[ $engine_version == *${QA_RELEASE_TAG#v}* ]]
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
journey_status=0
node "$root/journey.mjs" || journey_status=$?
python3 "$root/receipt.py" "$QA_RUNTIME/evidence/google-chat-probe.json" "$QA_RELEASE_TAG" > "$QA_RUNTIME/evidence/spec-results.json"
exit "$journey_status"
