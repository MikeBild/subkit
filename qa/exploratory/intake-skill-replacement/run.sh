#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]]
root="$PWD/qa/exploratory/intake-skill-replacement"
export QA_RUNTIME=$(mktemp -d "${TMPDIR:-/tmp}/subkit-curation-qa.XXXXXXXX")
export QA_RELEASE_TAG=$QA_PIN_TAG
GITHUB_OUTPUT="$QA_RUNTIME/release-output" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
export QA_RELEASE=$(sed -n 's/^release=//p' "$QA_RUNTIME/release-output")
export SUBKIT_IMAGE=$(jq -r .engine_image <<< "$QA_RELEASE")
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
export BIND_ADDRESS=127.0.0.1
read -r SUBKIT_HOST_PORT SUBKIT_DB_PORT < <(python3 -c 'import socket; a,b=socket.socket(),socket.socket(); a.bind(("127.0.0.1",0)); b.bind(("127.0.0.1",0)); print(a.getsockname()[1],b.getsockname()[1])')
export SUBKIT_HOST_PORT SUBKIT_DB_PORT
export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT"
project="qa-skill-replace-${QA_RUNTIME##*.}"
project=${project,,}
compose=(docker compose -p "$project" -f "$QA_RUNTIME/docker-compose.yml" -f "$PWD/qa/exploratory/knowledge-corrections/compose.yml")
mkdir -p "$QA_RUNTIME/evidence" "$QA_RUNTIME/home"
start=$SECONDS
stage=release
cleanup() {
  local code=$? teardown=0 remaining=0
  if [[ -f "$QA_RUNTIME/docker-compose.yml" ]]; then
    "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$QA_RUNTIME/evidence/containers.jsonl" || true
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/cloud/audit-engine-evidence.py > "$QA_RUNTIME/evidence/engine-http.jsonl" || true
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events |
      jq -c 'select((.module // "") | test("workflow|execution|audit|config"))' > "$QA_RUNTIME/evidence/engine-events.jsonl" || true
    "${compose[@]}" down --volumes --remove-orphans >/dev/null || teardown=$?
    remaining=$( { docker ps -aq --filter "label=com.docker.compose.project=$project";
      docker volume ls -q --filter "label=com.docker.compose.project=$project";
      docker network ls -q --filter "label=com.docker.compose.project=$project"; } | wc -l)
  fi
  rm -f "$QA_RUNTIME/key"
  printf '{"stage":"%s","exit_code":%d,"teardown_exit":%d,"remaining_resources":%d,"wall_seconds":%d}\n' \
    "$stage" "$code" "$teardown" "$remaining" "$((SECONDS-start))" > "$QA_RUNTIME/evidence/runner.json"
  printf 'Evidence directory %s/evidence\n' "$QA_RUNTIME"
  if (( teardown || remaining )); then exit 1; fi
}
trap cleanup EXIT
bash qa/release.sh docker-compose.yml
bash qa/release.sh subkit-linux-x64
chmod +x "$QA_RUNTIME/subkit-linux-x64"
export SUBKIT_CLI="$QA_RUNTIME/subkit-linux-x64"
[[ $("$SUBKIT_CLI" --version) == "$QA_PIN_VERSION" ]]
stage=compose
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180
engine=$("${compose[@]}" ps -q engine)
actual=$(docker inspect --format '{{.Image}}' "$engine")
expected=$(jq -r .engine_config_digest <<< "$QA_RELEASE")
[[ $actual == "$expected" ]]
manifest=$(docker inspect --format '{{.Config.Image}}' "$engine")
[[ $manifest == "$SUBKIT_IMAGE" ]]
engine_version=$("${compose[@]}" exec -T engine /usr/local/bin/engine.bin --version)
[[ $engine_version == *"$QA_PIN_VERSION"* ]]
jq -n --arg cli "$("$SUBKIT_CLI" --version)" --arg engine "$engine_version" \
  --arg image "$manifest" --arg config "$actual" --arg cli_sha256 "$(sha256sum "$SUBKIT_CLI" | cut -d' ' -f1)" \
  --arg product_revision "$(jq -r .product_commit <<< "$QA_RELEASE")" \
  --arg architecture "$(uname -sm)" \
  '{cli:$cli,engine:$engine,image:$image,config_digest:$config,cli_sha256:$cli_sha256,product_revision:$product_revision,architecture:$architecture}' > "$QA_RUNTIME/evidence/release.json"
jq '.asset_digests | with_entries(select(.key == "SHA256SUMS" or .key == "SHA256SUMS.sig" or .key == "docker-compose.yml"))' <<< "$QA_RELEASE" > "$QA_RUNTIME/evidence/signed-artifact-digests.json"
stage=journey
node "$root/journey.mjs"
