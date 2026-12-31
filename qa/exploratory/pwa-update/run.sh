#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(dirname "$0")/../../.."
root=$PWD
[[ "$(uname -s)" == Linux && "${GITHUB_ACTIONS:-}" != true ]]
assets=$(realpath "$1")
output=$(realpath -m "$2")
mkdir -p "$output"
test -z "$(ls -A "$output")"
from_tag=${QA_PWA_FROM_TAG:-$QA_PIN_PREVIOUS_TAG}
for tag in "$from_tag" "$QA_PIN_TAG"; do
  openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-qa/release-public-key.pem}" -rawin -in "$assets/$tag/SHA256SUMS" -sigfile "$assets/$tag/SHA256SUMS.sig"
  (cd "$assets/$tag"; awk '$2=="engine_linux_x64" || $2=="docker-compose.yml"' SHA256SUMS | sha256sum -c -)
  mkdir "$output/$tag"
  cp "$assets/$tag/"{SHA256SUMS,SHA256SUMS.sig,assets.json} "$output/$tag/"
done
scratch=$(mktemp -d)
project="qa-pwa-update-${scratch##*.}"; project=${project,,}
engine= browser=
compose=(docker compose -p "$project" -f "$assets/$from_tag/docker-compose.yml" -f "$scratch/ports.yml")
cleanup() {
  status=$?
  trap - EXIT
  set +e
  for pid in "$browser" "$engine"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; fi
  done
  source "$root/qa/provider-suites/compose-teardown.sh"
  qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
  [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true ]] || status=1
  rm -rf "$scratch"
  exit "$status"
}
trap cleanup EXIT
read -r port SUBKIT_DB_PORT storage < <(python3 - <<'PY'
import socket
socks=[socket.socket() for _ in range(3)]
for s in socks: s.bind(("127.0.0.1",0))
print(*(s.getsockname()[1] for s in socks))
PY
)
export SUBKIT_DB_PORT SUBKIT_DB_PASSWORD=$(openssl rand -hex 20)
export QA_BASE="http://127.0.0.1:$port" QA_FIRST_BOOTSTRAP=$(openssl rand -hex 32)
export QA_PWA_SYNC="$scratch" QA_PWA_OUTPUT="$output"
master=$(openssl rand -hex 32)
mkdir "$scratch/home" "$scratch/state" "$scratch/config"
cat >"$scratch/ports.yml" <<YAML
x-direct: &direct
  HTTP_PROXY: ""
  HTTPS_PROXY: ""
  ALL_PROXY: ""
  http_proxy: ""
  https_proxy: ""
  all_proxy: ""
services:
  object-store:
    command: server -ip=127.0.0.1 -ip.bind=0.0.0.0 -dir=/data -master.volumePreallocate=false -s3 -s3.port=9000 -s3.config=/etc/seaweedfs/s3.json
    environment: *direct
    ports: ["127.0.0.1:$storage:9000"]
YAML
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
printf 's3.bucket.create -name subkit\n' | "${compose[@]}" exec -T object-store timeout 20 weed shell -master 127.0.0.1:9333 -filer 127.0.0.1:8888
"${compose[@]}" exec -T object-store wget -q -O /dev/null http://127.0.0.1:8888/buckets/subkit/
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
start_engine() {
  chmod u+x "$assets/$1/engine_linux_x64"
  env -i TZ=UTC PATH="$PATH" HOME="$scratch/home" STATE_DIRECTORY="$scratch/state" CONFIGURATION_DIRECTORY="$scratch/config" \
    NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
    DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$QA_FIRST_BOOTSTRAP" SUBKIT_ALLOW_MOCK=1 \
    OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$storage" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
    OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
    "$assets/$1/engine_linux_x64" >"$scratch/engine.private" 2>&1 &
  engine=$!
  for _ in $(seq 1 70); do
    if curl -fsS --noproxy '*' "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
    kill -0 "$engine"
    sleep 1
  done
  curl -fsS --noproxy '*' "$QA_BASE/health" | jq -e --arg v "${1#v}" '.version==$v' >/dev/null
}
start_engine "$from_tag"
node "$root/qa/exploratory/pwa-update/journey.mjs" &
browser=$!
for _ in $(seq 1 120); do
  if [[ -f "$scratch/upgrade" ]]; then break; fi
  kill -0 "$browser" || { wait "$browser"; exit 2; }
  sleep 1
done
test -f "$scratch/upgrade"
kill "$engine"; wait "$engine" || true; engine=
start_engine "$QA_PIN_TAG"
touch "$scratch/upgraded"
wait "$browser"
