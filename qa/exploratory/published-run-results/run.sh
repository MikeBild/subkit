#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"; test -z "$(ls -A "$output")"
cd "$root"
node --check qa/exploratory/published-run-results/journey.mjs
if [ -z "${QA_PLAYWRIGHT_MODULE:-}" ]; then
  QA_PLAYWRIGHT_MODULE=$(node -e 'console.log(require.resolve("playwright",{paths:["./qa"]}))') || exit 77
fi
export QA_PLAYWRIGHT_MODULE
: "${QA_RELEASE:?runner must supply resolved release metadata}"
tag=$(python3 -c 'import json,sys; x=json.loads(sys.argv[1]); assert isinstance(x.get("tag"),str) and x["tag"].startswith("v"); print(x["tag"])' "$QA_RELEASE")
test "${QA_RELEASE_TAG:-$tag}" = "$tag"
: "${QA_CHROMIUM_EXECUTABLE:=/usr/bin/chromium}"; test -x "$QA_CHROMIUM_EXECUTABLE" || exit 77
runtime=$(mktemp -d); project="subkit-published-results-${runtime##*.}"; project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}; printf '{}\n' >"$runtime/docker/config.json"; export DOCKER_CONFIG="$runtime/docker"
pid=
cleanup() {
  test -z "$pid" || { kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; }
  down=0
  test ! -f "$runtime/ports.yml" || docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml" down --volumes --remove-orphans >/dev/null || down=$?
  remaining=$( { docker ps -aq --filter "label=com.docker.compose.project=$project"; docker volume ls -q --filter "label=com.docker.compose.project=$project"; docker network ls -q --filter "label=com.docker.compose.project=$project"; } | wc -l)
  printf '{"compose_down_exit":%s,"remaining_project_resources":%s}\n' "$down" "$remaining" >"$output/teardown.json"
  rm -rf "$runtime"
  (( down == 0 && remaining == 0 ))
}
trap cleanup EXIT
read -r port SUBKIT_DB_PORT s3_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b, socket.socket() as c:
 for x in (a,b,c): x.bind(("127.0.0.1",0))
 print(*(x.getsockname()[1] for x in (a,b,c)))
PY
)
export SUBKIT_DB_PORT SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)" QA_RUNTIME="$runtime" QA_RELEASE_TAG="$tag"
bootstrap=$(openssl rand -hex 32); master=$(openssl rand -hex 32); printf %s "$bootstrap" >"$runtime/bootstrap-token"
GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
binary="$runtime/engine"; curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$tag/engine_linux_x64" -o "$binary"
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -; chmod 700 "$binary"
cat >"$runtime/ports.yml" <<YAML
services:
  object-store:
    ports: ["127.0.0.1:$s3_port:9000"]
YAML
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
cd "$runtime"
env -i TZ=UTC PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=mock SUBKIT_ALLOW_MOCK=1 OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true "$binary" >engine.private.log 2>&1 & pid=$!
export QA_BASE="http://127.0.0.1:$port" CHROMIUM_BIN="$QA_CHROMIUM_EXECUTABLE" SUBKIT_BOOTSTRAP_KEY="$bootstrap"
for _ in $(seq 1 50); do curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1 && break; kill -0 "$pid"; sleep 1; done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
rc=0; node "$root/qa/exploratory/published-run-results/journey.mjs" || rc=$?
python3 "$root/qa/evidence.py" events <engine.private.log >evidence/engine.jsonl
for f in evidence/release.json evidence/published-results.json evidence/daily-result.md evidence/execution-contract.json evidence/engine.jsonl evidence/engine-requests.jsonl evidence/*.png; do
  if [ -f "$f" ]; then cp "$f" "$output/"; fi
done
if [[ ${QA_PUBLISHED_RESULT_SOURCE_LINK:-0} == 1 || ${QA_PUBLISHED_RESULT_FAILED_RETRY:-0} == 1 ]]; then
  cp evidence/published-results.json "$output/result.json"
else
  python3 "$root/qa/exploratory/published-run-results/receipt.py" evidence/published-results.json "$tag" >"$output/spec-results.json"
fi
exit "$rc"
