#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher-stage.sh"
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
: "${QA_RELEASE:?runner must supply an already resolved published release}"
tag=$(python3 -c 'import json,sys; value=json.loads(sys.argv[1]); tag=value.get("tag"); assert isinstance(tag,str) and tag.startswith("v"); print(tag)' "$QA_RELEASE")
if [ -n "${QA_RELEASE_TAG:-}" ] && [ "$QA_RELEASE_TAG" != "$tag" ]; then echo "QA_RELEASE_TAG differs from resolved QA_RELEASE tag" >&2; exit 77; fi
export QA_RELEASE_TAG="$tag"
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
runtime=$(mktemp -d)
project="${QA_PROJECT:-subkit-signed-cockpit-${runtime##*.}}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,docker}
if [[ -n "${QA_FIRST_ENGINE_CONFIG:-}" ]]; then
  install -m 600 "$QA_FIRST_ENGINE_CONFIG" "$runtime/config/subkit.config.json"
fi
printf '{}\n' > "$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
assets="$runtime/evidence"
compose=(docker compose -p "$project" -f "$assets/docker-compose.yml" -f "$runtime/ports.yml")
engine_pid=
fixture_pid=
started=$(date +%s)
cleanup() {
  status=$?
  set +e
  for pid in "$engine_pid" "$fixture_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; fi
  done
  if [[ -f "$runtime/engine.log" ]]; then
    if [[ "${QA_AUDIT_CORRELATION:-}" == 1 ]]; then
      python3 "$root/qa/cloud/audit-engine-evidence.py" <"$runtime/engine.log" >"$output/engine.jsonl"
    else python3 "$root/qa/evidence.py" events <"$runtime/engine.log" >"$output/engine.jsonl"; fi
  fi
  if [[ -f "$runtime/ports.yml" ]]; then
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  printf '{"wall_seconds":%s,"exit_code":%s}\n' "$(( $(date +%s) - started ))" "$status" > "$output/runtime.json"
  rm -rf "$runtime"
  exit "$status"
}
trap cleanup EXIT
qa_launcher_stage "$output" release
if [[ -n "${QA_CANDIDATE_RELEASE_CACHE:-}" ]]; then
  mkdir -p "$assets"
  cp "$QA_CANDIDATE_RELEASE_CACHE/"{release.json,SHA256SUMS,SHA256SUMS.sig,docker-compose.yml} "$assets/"
  jq -e --arg tag "$tag" --argjson requested "$QA_RELEASE"     '.tag == $tag and .product_commit == $requested.product_commit' "$assets/release.json" >/dev/null
else
  GITHUB_OUTPUT="$runtime/resolved.out" QA_RUNTIME="$runtime" python3 "$root/qa/release.py" resolve
fi
if [[ -n "${QA_FIRST_ENGINE_CACHE:-}" ]]; then cp "$QA_FIRST_ENGINE_CACHE" "$assets/engine_linux_x64"; fi
for asset in docker-compose.yml engine_linux_x64 SHA256SUMS SHA256SUMS.sig; do
  if [[ ! -f "$assets/$asset" ]]; then
    curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/$tag/$asset" -o "$assets/$asset"
  fi
done
openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-$root/qa/release-public-key.pem}" -rawin -in "$assets/SHA256SUMS" -sigfile "$assets/SHA256SUMS.sig"
(cd "$assets" && grep -E '  (docker-compose.yml|engine_linux_x64)$' SHA256SUMS | sha256sum -c -)
cp "$assets/SHA256SUMS" "$assets/SHA256SUMS.sig" "$assets/release.json" "$output/"
install -m 700 "$assets/engine_linux_x64" "$runtime/engine"
requested_db_port=${SUBKIT_DB_PORT:-}
read -r port SUBKIT_DB_PORT s3_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b, socket.socket() as c:
    for item in (a, b, c):
        item.bind(("127.0.0.1", 0))
    print(*(item.getsockname()[1] for item in (a, b, c)))
PY
)
port=${SUBKIT_HOST_PORT:-$port}
SUBKIT_DB_PORT=${requested_db_port:-$SUBKIT_DB_PORT}
s3_port=${QA_FIXTURE_PORT:-$s3_port}
export SUBKIT_DB_PORT SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
export QA_BASE="http://127.0.0.1:$port" QA_FIRST_OUTPUT="$output"
export QA_FIRST_ENGINE_SHA="$(sha256sum "$runtime/engine" | cut -d' ' -f1)"
export QA_FIRST_MACHINE_SHA="$(sha256sum /etc/machine-id | cut -d' ' -f1)"
export QA_FIRST_BOOTSTRAP=$(openssl rand -hex 32)
cat > "$runtime/ports.yml" <<YAML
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
qa_launcher_stage "$output" command-line
cli="$runtime/subkit"
if [[ -n "${QA_FIRST_CLI_CACHE:-}" ]]; then cp "$QA_FIRST_CLI_CACHE" "$cli"; else
  curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/$tag/subkit-linux-x64" -o "$cli"
fi
cli_digest=$(awk '$2 == "subkit-linux-x64" {print $1}' "$assets/SHA256SUMS")
printf '%s  %s\n' "$cli_digest" "$cli" | sha256sum -c -
chmod 700 "$cli"
bash "$root/qa/lib/cli-subject-version.sh" "$("$cli" --version)"
export QA_FIRST_CLI="$cli" QA_FIRST_CLI_SHA="$cli_digest" QA_FIRST_CLI_HOME="$runtime/home"
cd "$runtime"
# The default synthetic journeys bootstrap with mock responses in production.
local_model=(SUBKIT_ALLOW_MOCK=1)
fixture_proxy=http://127.0.0.1:1
if [[ "${2:-}" == */first-use-approver-binding/journey.mjs ]]; then
  node "$root/qa/task-personas/provider.mjs" "$runtime/provider-port" >provider.private.log 2>&1 &
  fixture_pid=$!
  for _ in $(seq 1 30); do
    if [[ -s provider-port ]]; then break; fi
    kill -0 "$fixture_pid"
    sleep 1
  done
  export QA_OPENAI_URL="http://127.0.0.1:$(cat provider-port)/v1"
  fixture_proxy="${QA_OPENAI_URL%/v1}"
  config="$runtime/config/subkit.config.json"
  if [[ ! -f "$config" ]]; then echo '{}' > "$config"; fi
  jq --arg url "$QA_OPENAI_URL" '.llm.providers.openai.base_url = $url' "$config" > "$config.tmp"
  mv "$config.tmp" "$config"
  local_model=(LLM_PROVIDER=openai OPENAI_BASE_URL="$QA_OPENAI_URL" OPENAI_API_KEY=synthetic-offline)
fi
engine_master_key=$(openssl rand -hex 32)
start_engine() {
  env -i TZ=UTC PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
    HTTPS_PROXY="$fixture_proxy" HTTP_PROXY="$fixture_proxy" NO_PROXY=127.0.0.1,localhost \
    NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
    DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
    MASTER_KEY="$engine_master_key" SUBKIT_BOOTSTRAP_KEY="$QA_FIRST_BOOTSTRAP" \
    OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
    OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
    "${local_model[@]}" "$runtime/engine" >> "$runtime/engine.log" 2>&1 &
  engine_pid=$!
  for _ in $(seq 1 50); do
    if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
    if ! kill -0 "$engine_pid" 2>/dev/null; then
      echo "Engine exited before it was ready" >&2
      python3 - "$runtime/engine.log" <<'PYLOG'
import json
import re
import sys
for line in open(sys.argv[1]):
    try:
        event = json.loads(line)
    except ValueError:
        continue
    if event.get("level") != "fatal":
        continue
    detail = {k: event[k] for k in ("action", "msg", "error") if k in event}
    print(re.sub(r"(?:postgres(?:ql)?|https?)://[^\s\"']+|[a-f0-9]{32,}",
                 "[redacted]", str(detail))[:1800], file=sys.stderr)
PYLOG
      exit 1
    fi
    sleep 1
  done
  curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
}
qa_launcher_stage "$output" engine-readiness
start_engine
if [[ -n "${QA_COCKPIT_RESTART_SETUP:-}" ]]; then
  node "$QA_COCKPIT_RESTART_SETUP"
  kill "$engine_pid"
  wait "$engine_pid" || true
  engine_pid=
  start_engine
fi
qa_launcher_stage "$output" journey
node "${2:-$root/qa/exploratory/installed-cockpit-positive/journey.mjs}"
