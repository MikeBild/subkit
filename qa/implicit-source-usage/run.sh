#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
runtime=$(mktemp -d)
project="subkit-implicit-source-usage-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
provider_pid=
cleanup() {
  if [[ -n "$provider_pid" ]]; then kill "$provider_pid" 2>/dev/null || true; wait "$provider_pid" 2>/dev/null || true; fi
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  source "$root/qa/provider-suites/compose-teardown.sh"
  qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
  rm -rf "$runtime"
  [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || exit 1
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
curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$QA_RELEASE_TAG/engine_linux_x64" -o "$binary"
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
YAML
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
cd "$runtime"
node "$root/qa/implicit-source-usage/provider.mjs" "$runtime/provider-port" >provider.private.log 2>&1 &
provider_pid=$!
for _ in $(seq 1 25); do
  [[ -s provider-port ]] && break
  kill -0 "$provider_pid"
  sleep 1
done
provider="http://127.0.0.1:$(cat provider-port)/v1"
printf '{"llm":{"providers":{"openai":{"base_url":"%s"}}}}\n' "$provider" >config/subkit.config.json
env -i TZ="UTC" PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
  DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
  MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=openai OPENAI_BASE_URL="$provider" OPENAI_API_KEY=synthetic-offline \
  OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
  OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
  "$binary" >engine.private.log 2>&1 &
pid=$!
export QA_BASE="http://127.0.0.1:$port"
for _ in $(seq 1 50); do
  if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  kill -0 "$pid"
  sleep 1
done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
result=0
node "$root/qa/implicit-source-usage/journey.mjs" || result=$?
python3 "$root/qa/evidence.py" events <engine.private.log >evidence/engine.jsonl
for artifact in evidence/engine.jsonl evidence/release.json evidence/observations.json evidence/provider.json evidence/*.png; do
  if [ -f "$artifact" ]; then cp "$artifact" "$output/"; fi
done
exit "$result"
