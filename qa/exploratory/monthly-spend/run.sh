#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
date -u +%FT%TZ >"$output/start.txt"
df -Pk "$output" | awk 'NR==2 {print $4}' >"$output/free-kib-before.txt"
git -C "$root" rev-parse HEAD >"$output/qa-commit.txt"
hostname | sha256sum | cut -d' ' -f1 >"$output/host-sha256.txt"
runtime=$(mktemp -d)
project="subkit-monthly-spend-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
model_pid=
cleanup() {
  local status=$?
  if [ -n "$model_pid" ]; then kill "$model_pid" 2>/dev/null || true; wait "$model_pid" 2>/dev/null || true; fi
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  if [ -f "$runtime/ports.yml" ]; then
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  df -Pk "$output" | awk 'NR==2 {print $4}' >"$output/free-kib-after.txt"
  date -u +%FT%TZ >"$output/end.txt"
  rm -rf "$runtime"
  printf '%s\n' "$status" >"$output/exit-code.txt"
  exit "$status"
}
trap cleanup EXIT
read -r port SUBKIT_DB_PORT s3_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b, socket.socket() as c:
    for item in (a, b, c):
        item.bind(("127.0.0.1", 0))
    print(*(item.getsockname()[1] for item in (a, b, c)))
PY
)
export SUBKIT_DB_PORT SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
bootstrap=$(openssl rand -hex 32)
master=$(openssl rand -hex 32)
printf '%s' "$bootstrap" >"$runtime/bootstrap-token"
cd "$root"
export QA_RUNTIME="$runtime"
export QA_RELEASE_TAG=${QA_RELEASE_TAG:-$QA_PIN_TAG}
if [[ -n ${QA_RELEASE:-} ]]; then
  GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
else
  GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve-tag "$QA_RELEASE_TAG"
fi
[[ $(jq -er .tag "$runtime/evidence/release.json") == "$QA_RELEASE_TAG" ]]
binary="$runtime/engine_linux_x64"
if [ -n "${QA_SPEND_ENGINE_BINARY:-}" ]; then
  cp -- "$QA_SPEND_ENGINE_BINARY" "$binary"
else
  curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$QA_RELEASE_TAG/engine_linux_x64" -o "$binary"
fi
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
chmod 700 "$binary"
cat >"$runtime/ports.yml" <<YAML
services:
  object-store-init:
    environment: &local
      HTTP_PROXY: ""
      HTTPS_PROXY: ""
      ALL_PROXY: ""
      http_proxy: ""
      https_proxy: ""
      all_proxy: ""
      NO_PROXY: localhost,127.0.0.1,object-store
      no_proxy: localhost,127.0.0.1,object-store
  object-store:
    environment: *local
    ports:
      - "127.0.0.1:$s3_port:9000"
    healthcheck:
      interval: 2s
YAML
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
cd "$runtime"
model_provider=mock
model_url=
if [[ ${2:-existing} == existing || ${2:-} == task-continue ]]; then
  provider="$root/qa/exploratory/monthly-spend/provider.mjs"
  if [[ ${2:-} == task-continue ]]; then
    provider="$root/qa/task-personas/provider.mjs"
    export QA_SPEND_TASK_CONTINUE=true
  fi
  node "$provider" "$runtime/model-port" >model.private.log 2>&1 &
  model_pid=$!
  for _ in $(seq 1 25); do
    [[ -s model-port ]] && break
    kill -0 "$model_pid"
    sleep 1
  done
  model_provider=openai
  model_url="http://127.0.0.1:$(cat model-port)/v1"
  printf '{"llm":{"providers":{"openai":{"base_url":"%s"}}}}\n' "$model_url" >config/subkit.config.json
fi
provider_env=()
if [[ "$model_provider" == mock ]]; then
  provider_env+=(SUBKIT_ALLOW_MOCK=1)
else
  provider_env+=("OPENAI_BASE_URL=$model_url")
fi
env -i "${provider_env[@]}" TZ="${QA_SPEND_ENGINE_TZ:-Europe/Berlin}" PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
  DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
  MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER="$model_provider" OPENAI_API_KEY=synthetic-offline \
  OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
  OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
  "$binary" >engine.private.log 2>&1 &
pid=$!
export QA_BASE="http://127.0.0.1:$port" QA_SPEND_POSTGRES="$project-postgres-1"
for _ in $(seq 1 50); do
  if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  kill -0 "$pid"
  sleep 1
done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
cp evidence/{release.json,SHA256SUMS,SHA256SUMS.sig} "$output/"
export QA_SPEND_CLI="$runtime/subkit-linux-x64"
if [ -n "${QA_SPEND_CLI_BINARY:-}" ]; then
  cp -- "$QA_SPEND_CLI_BINARY" "$QA_SPEND_CLI"
else
  curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$QA_RELEASE_TAG/subkit-linux-x64" -o "$QA_SPEND_CLI"
fi
cli_digest=$(jq -r '.asset_digests["subkit-linux-x64"] | sub("^sha256:";"")' evidence/release.json)
printf '%s  %s\n' "$cli_digest" "$QA_SPEND_CLI" | sha256sum -c -
chmod 700 "$QA_SPEND_CLI"
"$QA_SPEND_CLI" --version > "$output/cli-version.txt"
sha256sum "$binary" | cut -d' ' -f1 >"$output/engine-sha256.txt"
export QA_SPEND_OUTPUT="$output"
case "${2:-existing}" in
  existing) entry=journey.mjs ;;
  documented|task-continue) entry=documented.mjs ;;
  *) echo 'Unknown monthly-spend cohort' >&2; exit 2 ;;
esac
result=0
node "$root/qa/exploratory/monthly-spend/$entry" || result=$?
if [[ -f evidence/provider.json ]]; then cp evidence/provider.json "$output/task-provider.json"; fi
python3 "$root/qa/evidence.py" events <engine.private.log >"$output/engine-events.jsonl"
exit "$result"
