#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(dirname "$0")/../../.."
output=$(realpath -m "${1:?Supply a fresh evidence directory}")
mode=${2:-review}
mkdir "$output"
runtime=$(mktemp -d)
project="subkit-offline-review-${runtime##*.}"
project=${project,,}
export QA_RUNTIME="$runtime"
export GITHUB_OUTPUT="$runtime/resolve.out"
export QA_GATEWAY_SCRIPT="$PWD/qa/exploratory/signed-registration-local-transport/gateway.mjs"
export QA_OUTPUT="$output"
export SUBKIT_BOOTSTRAP_KEY="$(openssl rand -hex 32)"
export SUBKIT_DB_PASSWORD="$(openssl rand -hex 24)"
export MASTER_KEY="$(openssl rand -hex 32)"
export SUBKIT_HOST_PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f qa/exploratory/official-origin-review/compose.yml)
if [[ "$mode" == google-chat-surface && "${QA_CHAT_RAM_OBJECT_STORE:-0}" == 1 ]]; then
  cat >"$runtime/object-store-memory.yml" <<'YAML'
services:
  object-store:
    volumes: !reset []
    tmpfs: ["/data:size=268435456"]
  postgres:
    volumes: !reset []
    tmpfs: ["/var/lib/postgresql/data:size=536870912"]
YAML
  compose+=(-f "$runtime/object-store-memory.yml")
fi
cleanup() {
  local status=$?
  trap - EXIT
  if test -f "$runtime/evidence/docker-compose.yml"; then
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events > "$output/engine.jsonl" || true
    if [[ "$mode" == google-chat-surface ]]; then
      "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null |
        jq -Rrc 'fromjson? | select(.event == "boot_preflight_fail" or (.code == "object_store_unreachable")) | {event,code}' >"$output/boot-failures.jsonl" || true
      "${compose[@]}" logs --no-color --no-log-prefix engine postgres 2>/dev/null | python3 qa/exploratory/slack-chat/diagnostics.py >"$output/install-runtime.jsonl" || true
    fi
    source qa/provider-suites/compose-teardown.sh
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  rm -rf "$runtime"
  date -u +%FT%TZ > "$output/end.txt"
  printf '%s\n' "$status" > "$output/exit-code.txt"
  exit "$status"
}
trap cleanup EXIT
date -u +%FT%TZ > "$output/start.txt"
df -PB1 "$output" | awk 'NR==2 {print $4}' >"$output/free-bytes-before.txt"
git rev-parse HEAD > "$output/qa-commit.txt"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
cp "$runtime"/evidence/{release.json,SHA256SUMS,SHA256SUMS.sig} "$output/"
export SUBKIT_IMAGE="$(jq -er .engine_image "$output/release.json")"
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --pull never --wait --wait-timeout 180
engine=$("${compose[@]}" ps -q engine)
network="${project}_default"
test "$(docker network inspect "$network" --format '{{.Internal}}')" = true
test "$(docker inspect "$engine" --format '{{len .NetworkSettings.Networks}}')" = 1
test "$(docker inspect "$engine" --format '{{.Image}}')" = "$(jq -er .engine_config_digest "$output/release.json")"
docker exec "$engine" cat /proc/net/route > "$output/engine-routes.txt"
awk 'NR>1 && $2=="00000000"{exit 1}' "$output/engine-routes.txt"
jq -n --arg image "$(docker inspect "$engine" --format '{{.Image}}')"   '{image:$image,engine_networks:1,engine_network_internal:true,ipv4_default_route:false,external_provider_calls_permitted:false}' > "$output/isolation.json"
case "${2:-review}" in
  review) node qa/exploratory/official-origin-review/journey.mjs ;;
  weekly-preparation) node qa/exploratory/official-origin-review/weekly-preparation.mjs ;;
  google-chat-surface)
    export QA_CHAT_ENGINE_CONTAINER="$engine"
    export QA_RELEASE="$(cat "$output/release.json")"
    export QA_CHAT_CLI="$runtime/subkit-linux-x64"
    if [[ -n ${QA_CHAT_CLI_BINARY:-} ]]; then
      export QA_CHAT_CLI="$QA_CHAT_CLI_BINARY"
    else
      python3 qa/release.py download subkit-linux-x64
    fi
    digest=$(jq -er '.asset_digests["subkit-linux-x64"] | sub("^sha256:"; "")' "$output/release.json")
    printf '%s  %s\n' "$digest" "$QA_CHAT_CLI" | sha256sum -c -
    if [[ "$QA_CHAT_CLI" == "$runtime/"* ]]; then chmod 700 "$QA_CHAT_CLI"; fi
    "$QA_CHAT_CLI" --version >"$output/cli-version.txt"
    node qa/exploratory/official-origin-review/google-chat-surface.mjs ;;
  *) exit 2 ;;
esac
