#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
mode=${2:-manual}
case "$mode" in manual|fallback) ;; *) echo "Unknown provider journey" >&2; exit 2 ;; esac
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
project="subkit-first-run-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,docker}
printf '{}\n' > "$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
assets="$runtime/evidence"
GITHUB_OUTPUT="$runtime/resolved.out" QA_RUNTIME="$runtime" python3 "$root/qa/release.py" resolve
compose=(docker compose -p "$project" -f "$assets/docker-compose.yml" -f "$runtime/ports.yml")
engine_pid=
provider_pid=
provider_b_pid=
started=$(date +%s)
cleanup() {
  status=$?
  set +e
  for pid in "$engine_pid" "$provider_pid" "$provider_b_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; fi
  done
  if [[ -f "$runtime/engine.log" ]]; then python3 "$root/qa/evidence.py" events < "$runtime/engine.log" > "$output/engine.jsonl"; fi
  if [[ -f "$runtime/ports.yml" ]]; then
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  { docker ps -aq --filter "label=com.docker.compose.project=$project"
    docker volume ls -q --filter "label=com.docker.compose.project=$project"
    docker network ls -q --filter "label=com.docker.compose.project=$project"; } > "$output/cleanup-residual.txt"
  if [[ -s "$output/cleanup-residual.txt" ]]; then status=1; fi
  printf '{"wall_seconds":%s,"exit_code":%s}\n' "$(( $(date +%s) - started ))" "$status" > "$output/runtime.json"
  rm -rf "$runtime"
  exit "$status"
}
trap cleanup EXIT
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
read -r port SUBKIT_DB_PORT s3_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b, socket.socket() as c:
    for item in (a, b, c):
        item.bind(("127.0.0.1", 0))
    print(*(item.getsockname()[1] for item in (a, b, c)))
PY
)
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
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
export QA_PROBE_ACCEPT=$(openssl rand -hex 16)
export QA_PROBE_REFUSE=$(openssl rand -hex 16)
export QA_CHAT_MARKER="first-user-turn-$(openssl rand -hex 5)"
for fixture in a b; do
  fixture_script=provider.mjs
  if [[ "$mode" == fallback ]]; then fixture_script=fallback-provider.mjs; fi
  node "$root/qa/exploratory/first-run-provider/$fixture_script" "$runtime/provider-$fixture-port" "$output/provider-$fixture.jsonl" "$fixture" > "$runtime/provider-$fixture.log" 2>&1 &
  if [[ "$fixture" == a ]]; then provider_pid=$!; else provider_b_pid=$!; fi
  for _ in $(seq 1 20); do
    if [[ -s "$runtime/provider-$fixture-port" ]]; then break; fi
    kill -0 "$!"
    sleep 1
  done
done
export QA_FIRST_PROVIDER_A="http://127.0.0.1:$(cat "$runtime/provider-a-port")/v1"
export QA_FIRST_PROVIDER_B="http://127.0.0.1:$(cat "$runtime/provider-b-port")/v1"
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
env -i TZ=UTC PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
  HTTPS_PROXY=http://127.0.0.1:1 HTTP_PROXY=http://127.0.0.1:1 NO_PROXY=127.0.0.1,localhost \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
  DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
  MASTER_KEY="$(openssl rand -hex 32)" SUBKIT_BOOTSTRAP_KEY="$QA_FIRST_BOOTSTRAP" SUBKIT_ALLOW_MOCK=1 \
  OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
  OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
  "$runtime/engine" > "$runtime/engine.log" 2>&1 &
engine_pid=$!
for _ in $(seq 1 50); do
  if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$engine_pid" 2>/dev/null; then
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
entry=journey.mjs
if [[ "$mode" == fallback ]]; then entry=fallback.mjs; fi
export QA_FIRST_POSTGRES="$project-postgres-1"
node "$root/qa/exploratory/first-run-provider/$entry"
