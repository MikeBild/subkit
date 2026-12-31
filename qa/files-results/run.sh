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
cd "$root"
git diff --quiet HEAD -- qa/files-results qa/release.py qa/provider-suites/compose-teardown.sh
git rev-parse HEAD >"$output/qa-commit.txt"
sha256sum qa/files-results/{run.sh,journey.py,workflow-data.py} qa/release.py qa/release-public-key.pem qa/provider-suites/compose-teardown.sh >"$output/harness-sha256.txt"
runtime=$(mktemp -d)
project="subkit-files-results-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
cleanup() {
  shutdown=not_started
  if [ -n "$pid" ]; then
    shutdown=completed
    kill "$pid" 2>/dev/null || true
    for _ in $(seq 1 100); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    if kill -0 "$pid" 2>/dev/null; then
      shutdown=forced_after_timeout
      kill -KILL "$pid" 2>/dev/null || true
    fi
    wait "$pid" 2>/dev/null || true
  fi
  printf '%s\n' "$shutdown" >"$output/engine-stop.txt"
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
release_cache=${QA_SIGNED_RELEASE_CACHE:?Supply the verified release cache}
cp "$release_cache"/evidence/{release.json,SHA256SUMS,SHA256SUMS.sig,docker-compose.yml} "$runtime/evidence/"
cp "$runtime/evidence/"{release.json,SHA256SUMS,SHA256SUMS.sig} "$output/"
openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-qa/release-public-key.pem}" -rawin \
  -in "$runtime/evidence/SHA256SUMS" -sigfile "$runtime/evidence/SHA256SUMS.sig"
for asset in engine_linux_x64 docker-compose.yml; do
  expected=$(awk -v name="$asset" '$2==name {print $1}' "$runtime/evidence/SHA256SUMS")
  src="$release_cache/$asset"
  [[ "$asset" != docker-compose.yml ]] || src="$runtime/evidence/$asset"
  printf '%s  %s\n' "$expected" "$src" | sha256sum -c -
done
jq -e --arg tag "$QA_PIN_TAG" --arg commit "$QA_PIN_COMMIT" --argjson id "$QA_PIN_RELEASE_ID" '.tag==$tag and .product_commit==$commit and .release_id==$id' "$output/release.json" >/dev/null
binary="$runtime/engine_linux_x64"
cp "$release_cache/engine_linux_x64" "$binary"
chmod 700 "$binary"
cat >"$runtime/ports.yml" <<YAML
services:
  object-store:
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
python3 "$root/qa/files-results/journey.py" "$output" "${2:?Supply the journey mode}"
