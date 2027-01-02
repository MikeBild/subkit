#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]]
root="$PWD/qa/exploratory/recipes-linear"
if [[ $# -gt 0 ]]; then
  [[ "$1" == "$QA_RUNTIME/evidence" ]]
else
  export QA_RUNTIME=$(mktemp -d "${TMPDIR:-/tmp}/subkit-recipes.XXXXXXXX")
  export QA_RELEASE_TAG=$QA_PIN_TAG
  GITHUB_OUTPUT="$QA_RUNTIME/release-output" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
  export QA_RELEASE=$(sed -n 's/^release=//p' "$QA_RUNTIME/release-output")
fi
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
project="${QA_PROJECT:-qa-linear-${QA_RUNTIME##*.}}"
project=${project,,}
compose=(docker compose -p "$project" -f "$QA_RUNTIME/docker-compose.yml" -f "$root/compose.yml")
mkdir -p "$QA_RUNTIME/evidence" "$QA_RUNTIME/home"
start=$SECONDS
stage=release
cleanup() {
  local code=$? teardown=0 remaining=0
  if [[ -f "$QA_RUNTIME/docker-compose.yml" ]]; then
    "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$QA_RUNTIME/evidence/containers.jsonl" || true
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events |
      jq -c 'select((.module // "") | test("connector|execution|audit|config"))' > "$QA_RUNTIME/evidence/engine-events.jsonl" || true
    source qa/provider-suites/compose-teardown.sh
    qa_provider_compose_teardown "$project" "$QA_RUNTIME/evidence/teardown.json" "${compose[@]}"
    teardown=$QA_PROVIDER_TEARDOWN_EXIT
    remaining=${QA_PROVIDER_REMAINING_RESOURCES:-1}
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true ]] || teardown=1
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
subject_version=$(python3 qa/lib/subject_version.py)
[[ $("$SUBKIT_CLI" --version) == "$subject_version" ]]
stage=compose
export FIXTURE_LIB="$QA_RUNTIME/graphql"
mkdir -p "$FIXTURE_LIB"
npm pack graphql@16.11.0 --pack-destination "$QA_RUNTIME" --cache "$QA_RUNTIME/npm-cache" --silent >/dev/null
[[ $(openssl dgst -sha512 -binary "$QA_RUNTIME/graphql-16.11.0.tgz" | base64 -w0) == mS1lbMsxgQj6hge1XZ6p7GPhbrtFwUFYi3wRzXAC/FmYnyXMTvvI3td3rjmQ2u8ewXueaSvRPWaEcgVVOT9Jnw== ]]
tar -xzf "$QA_RUNTIME/graphql-16.11.0.tgz" -C "$FIXTURE_LIB" --strip-components=1
# Only the verified public library is mounted for the separate node UID.
chmod -R a+rX "$FIXTURE_LIB"
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180
engine=$("${compose[@]}" ps -q engine)
actual=$(docker inspect --format '{{.Image}}' "$engine")
expected=$(jq -r .engine_config_digest <<< "$QA_RELEASE")
[[ $actual == "$expected" ]]
manifest=$(docker inspect --format '{{.Config.Image}}' "$engine")
[[ $manifest == "$SUBKIT_IMAGE" ]]
engine_version=$("${compose[@]}" exec -T engine /usr/local/bin/engine.bin --version)
[[ $engine_version == "$subject_version" ]]
jq -n --arg tag "$QA_RELEASE_TAG" --arg cli "$("$SUBKIT_CLI" --version)" --arg engine "$engine_version" \
  --arg image "$manifest" --arg config "$actual" --arg cli_sha256 "$(sha256sum "$SUBKIT_CLI" | cut -d' ' -f1)" \
  --arg product_revision "$(jq -r .product_commit <<< "$QA_RELEASE")" \
  --arg architecture "$(uname -sm)" \
  '{tag:$tag,cli:$cli,engine:$engine,image:$image,config_digest:$config,cli_sha256:$cli_sha256,product_revision:$product_revision,architecture:$architecture}' > "$QA_RUNTIME/evidence/release.json"
stage=bootstrap
node qa/smoke.mjs bootstrap cockpit
export SUBKIT_API_KEY=$(cat "$QA_RUNTIME/key")
rm "$QA_RUNTIME/key"
stage=journey
export QA_ENGINE_CONTAINER=$engine
QA_DOCKER_HOST_GATEWAY=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')
export QA_DOCKER_HOST_GATEWAY
HOME="$QA_RUNTIME/home" SUBKIT_ENGINE_URL="$QA_BASE" NO_COLOR=1 NO_UPDATE_CHECK=1 \
  "$SUBKIT_CLI" settings set egress.mode '"permissive"' --json > /dev/null
node "$root/journey.mjs"
