#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
cd "$root"
bash -n qa/business-data/run.sh
node --check qa/business-data/journeys.mjs
if ! node -e 'require.resolve("playwright", {paths: ["./qa"]})' >/dev/null 2>&1; then
  echo "business-data requires Playwright; run npm ci --prefix qa" >&2
  exit 77
fi
if [[ $# -eq 2 ]]; then
  case "$1" in
    decisions) export QA_BUSINESS_DECISIONS=1 QA_BUSINESS_BATCH=0 ;;
    delivery) export QA_BUSINESS_DELIVERY=1 QA_BUSINESS_BATCH=0 QA_BUSINESS_DECISIONS=0 ;;
    batch) export QA_BUSINESS_BATCH=1 QA_BUSINESS_DECISIONS=0 ;;
    *) exit 2 ;;
  esac
  shift
fi
node qa/business-data/journeys.mjs --check-fixtures
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
runtime=$(mktemp -d)
project="subkit-business-data-${runtime##*.}"
project=${QA_PROJECT:-${project,,}}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
cleanup() {
  local status=$?
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  if [[ -f "$runtime/ports.yml" ]]; then
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  rm -rf "$runtime"
  exit "$status"
}
trap cleanup EXIT
read -r allocated_port allocated_db_port s3_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b, socket.socket() as c:
    for item in (a, b, c):
        item.bind(("127.0.0.1", 0))
    print(*(item.getsockname()[1] for item in (a, b, c)))
PY
)
# The journey runner reserves the ports of its isolated suite; standalone runs allocate them.
port=${SUBKIT_HOST_PORT:-$allocated_port}
export SUBKIT_DB_PORT=${SUBKIT_DB_PORT:-$allocated_db_port}
export SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
bootstrap=$(openssl rand -hex 32)
master=$(openssl rand -hex 32)
printf '%s' "$bootstrap" >"$runtime/bootstrap-token"
cd "$root"
: "${QA_RELEASE:?runner must supply an already resolved published release}"
tag=$(python3 -c 'import json,sys; release=json.loads(sys.argv[1]); tag=release.get("tag"); assert isinstance(tag,str) and tag.startswith("v"); print(tag)' "$QA_RELEASE")
if [ -n "${QA_RELEASE_TAG:-}" ] && [ "$QA_RELEASE_TAG" != "$tag" ]; then
  echo "QA_RELEASE_TAG differs from resolved QA_RELEASE tag" >&2
  exit 77
fi
export QA_RUNTIME="$runtime" QA_RELEASE_TAG="$tag"
: "${QA_CHROMIUM_EXECUTABLE:=/usr/bin/chromium}"
if [ ! -x "$QA_CHROMIUM_EXECUTABLE" ]; then
  echo "business-data requires an executable Chromium at QA_CHROMIUM_EXECUTABLE" >&2
  exit 77
fi
export QA_CHROMIUM_EXECUTABLE
GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
binary="$runtime/engine_linux_x64"
if [[ -n "${QA_BUSINESS_ENGINE_CACHE:-}" ]]; then
  cp -- "$QA_BUSINESS_ENGINE_CACHE" "$binary"
else
  curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$tag/engine_linux_x64" -o "$binary"
fi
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
env -i TZ="UTC" PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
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
  kill -0 "$pid"
  sleep 1
done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
result=0
node "$root/qa/business-data/journeys.mjs" || result=$?
if [[ ${QA_BUSINESS_DELIVERY:-} == 1 ]]; then
  python3 "$root/qa/evidence.py" events <engine.private.log >"$output/engine-events.jsonl"
  cp evidence/*.png "$output/" 2>/dev/null || true
fi
for artifact in evidence/release.json evidence/result.json evidence/spec-results.json; do
  if [ -f "$artifact" ]; then cp "$artifact" "$output/"; fi
done
exit "$result"
