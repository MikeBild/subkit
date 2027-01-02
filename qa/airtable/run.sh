#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher-stage.sh"
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
runtime=$(mktemp -d)
project="subkit-airtable-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
receiver_pid=
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  if [ -n "$receiver_pid" ]; then kill "$receiver_pid" 2>/dev/null || true; wait "$receiver_pid" 2>/dev/null || true; fi
  local down=0 remaining
  if [ -f "$runtime/ports.yml" ]; then "${compose[@]}" down --volumes --remove-orphans >/dev/null || down=$?; fi
  remaining=$( { docker ps -aq --filter "label=com.docker.compose.project=$project"
    docker volume ls -q --filter "label=com.docker.compose.project=$project"
    docker network ls -q --filter "label=com.docker.compose.project=$project"; } | wc -l)
  printf '{"compose_down_exit":%s,"remaining_project_resources":%s}\n' "$down" "$remaining" >"$output/teardown.json"
  rm -rf "$runtime"
  if (( down || remaining )); then exit 1; fi
}
trap cleanup EXIT
qa_launcher_stage "$output" release
read -r port SUBKIT_DB_PORT s3_port receiver_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b, socket.socket() as c, socket.socket() as d:
    for item in (a, b, c, d):
        item.bind(("127.0.0.1", 0))
    print(*(item.getsockname()[1] for item in (a, b, c, d)))
PY
)
export SUBKIT_DB_PORT SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
bootstrap=$(openssl rand -hex 32)
master=$(openssl rand -hex 32)
printf '%s' "$bootstrap" >"$runtime/bootstrap-token"
cd "$root"
export QA_RUNTIME="$runtime"
: "${QA_RELEASE:?runner must supply resolved release metadata}"
QA_RELEASE="$QA_RELEASE" GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
read -r release_tag release_version < <(QA_RELEASE="$QA_RELEASE" python3 qa/lib/subject_version.py --with-tag)
test "${QA_RELEASE_TAG:-$release_tag}" = "$release_tag"
export QA_RELEASE_TAG="$release_tag"
binary="$runtime/engine_linux_x64"
curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$release_tag/engine_linux_x64" -o "$binary"
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
export QA_CLI="$runtime/subkit"
curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$release_tag/subkit-linux-x64" -o "$QA_CLI"
cli_digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["subkit-linux-x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$cli_digest" "$QA_CLI" | sha256sum -c -
chmod 700 "$binary" "$QA_CLI"
test "$("$QA_CLI" --version)" = "$release_version"
cat >"$runtime/ports.yml" <<YAML
services:
  object-store:
    ports:
      - "127.0.0.1:$s3_port:9000"
YAML
qa_launcher_stage "$output" compose-dependencies
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
qa_launcher_stage "$output" object-store-initialization
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
cd "$runtime"
export QA_RECEIVER="http://127.0.0.1:$receiver_port/v0"
export QA_AIRTABLE_TOKEN="pat$(openssl rand -hex 24)"
node "$root/qa/airtable/receiver.mjs" "$receiver_port" >receiver.private.log 2>&1 &
receiver_pid=$!
qa_launcher_stage "$output" engine-readiness
env -i TZ="UTC" PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" QA_RELEASE_TAG="$QA_RELEASE_TAG" \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
  DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
  MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=mock SUBKIT_ALLOW_MOCK=1 \
  OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
  OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
  "$binary" >engine.private.log 2>&1 &
pid=$!
export QA_BASE="http://127.0.0.1:$port"
for _ in $(seq 1 50); do
  if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  qa_engine_running "$pid" engine.private.log
  sleep 1
done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
if [ "${QA_AIRTABLE_SCENARIO:-}" = changed-record-boundary ]; then
  kill -0 "$pid"
  sha256sum "$binary" | cut -d' ' -f1 >"$output/engine-executable.sha256"
  "$QA_CLI" --version >"$output/cli-version.txt"
  cp evidence/SHA256SUMS evidence/SHA256SUMS.sig "$output/"
fi
qa_launcher_stage "$output" journey
result=0
node "$root/qa/airtable/journey.mjs" || result=$?
python3 "$root/qa/evidence.py" events <engine.private.log >evidence/engine.jsonl
for artifact in evidence/release.json evidence/observations.json evidence/engine.jsonl evidence/airtable-http.jsonl evidence/recipes.json evidence/*.png; do
  if [ -f "$artifact" ]; then cp "$artifact" "$output/"; fi
done
exit "$result"
