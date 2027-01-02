#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher-stage.sh"
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
cd "$root"
bash -n qa/task-personas/run.sh
node --check qa/task-personas/journeys.mjs
if ! node -e 'require.resolve(process.env.QA_PLAYWRIGHT_MODULE || "playwright", {paths: ["./qa"]})' >/dev/null 2>&1; then
  echo "task-personas requires Playwright; run npm ci --prefix qa" >&2
  exit 77
fi
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
runtime=$(mktemp -d)
project="subkit-task-personas-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
provider_pid=
cleanup() {
  if [ -n "$provider_pid" ]; then kill "$provider_pid" 2>/dev/null || true; wait "$provider_pid" 2>/dev/null || true; fi
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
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
: "${QA_RELEASE:?runner must supply an already resolved published release}"
tag=$(python3 -c 'import json,sys; release=json.loads(sys.argv[1]); tag=release.get("tag"); assert isinstance(tag,str) and tag.startswith("v"); print(tag)' "$QA_RELEASE")
if [ -n "${QA_RELEASE_TAG:-}" ] && [ "$QA_RELEASE_TAG" != "$tag" ]; then
  echo "QA_RELEASE_TAG differs from resolved QA_RELEASE tag" >&2
  exit 77
fi
: "${QA_CHROMIUM_EXECUTABLE:=/usr/bin/chromium}"
if [ ! -x "$QA_CHROMIUM_EXECUTABLE" ]; then
  echo "task-personas requires an executable Chromium at QA_CHROMIUM_EXECUTABLE" >&2
  exit 77
fi
export QA_RUNTIME="$runtime" QA_RELEASE_TAG="$tag" QA_CHROMIUM_EXECUTABLE
GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
binary="$runtime/engine_linux_x64"
curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$tag/engine_linux_x64" -o "$binary"
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
python3 - "$runtime/evidence/release.json" "$output/release-verification.json" "$digest" <<'PYVERIFY'
import json
import sys
from pathlib import Path
release = json.loads(Path(sys.argv[1]).read_text())
Path(sys.argv[2]).write_text(json.dumps({
    "release_id": release["release_id"],
    "tag": release["tag"],
    "product_commit": release["product_commit"],
    "release_manifest_signatures_verified": True,
    "engine_sha256_verified_against_signed_manifest": sys.argv[3],
}, indent=2) + "\n")
PYVERIFY
chmod 700 "$binary"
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
qa_launcher_stage "$output" local-provider
node "$root/qa/task-personas/provider.mjs" "$runtime/provider-port" >provider.private.log 2>&1 &
provider_pid=$!
for _ in $(seq 1 30); do if [ -s provider-port ]; then break; fi; kill -0 "$provider_pid"; sleep 1; done
export QA_OPENAI_URL="http://127.0.0.1:$(cat provider-port)/v1"
printf '{"llm":{"providers":{"openai":{"base_url":"%s"}}}}\n' "$QA_OPENAI_URL" >config/subkit.config.json
qa_launcher_stage "$output" engine-readiness
env -i TZ="${QA_TASK_ENGINE_TZ:-Europe/Berlin}" PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
  DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
  MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=openai OPENAI_BASE_URL="$QA_OPENAI_URL" OPENAI_API_KEY=synthetic-offline \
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
qa_launcher_stage "$output" journey
result=0
shift
if [ "$#" -gt 0 ]; then
  node "$root/qa/task-personas/journeys.mjs" "$@" || result=$?
else
  node "$root/qa/task-personas/journeys.mjs" plan cancel-edit review retry rework withdraw || result=$?
  python3 "$root/qa/task-personas/receipt.py" "$runtime/evidence/observations.json" "$output/spec-results.json" "$tag" \
    "$root/qa/journeys/catalog.json"
fi
if [[ -f engine.private.log ]]; then
  python3 "$root/qa/evidence.py" events <engine.private.log >evidence/engine.jsonl
fi
for artifact in evidence/release.json evidence/engine.jsonl evidence/observations.json evidence/provider.json evidence/workspace-language-provider.json evidence/conversion-model-context.json evidence/*.png; do
  if [ -f "$artifact" ]; then cp "$artifact" "$output/"; fi
done
exit "$result"
