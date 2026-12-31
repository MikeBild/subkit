#!/usr/bin/env bash
set -Eeuo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
root=$PWD
shard="$root/qa/exploratory/clipper"
runtime=$(mktemp -d "${QA_CLIPPER_ROOT:-/tmp}/subkit-clipper-XXXXXXXX")
export QA_RUNTIME="$runtime"
suffix=${runtime##*-}
export QA_PROJECT="subkit-clipper-${suffix,,}"
export SUBKIT_IMAGE=mikebild/subkit@sha256:59fff1b25c66285165705e20b42e85fdb4d8d8d98bf9f3412e6e778fdb92e8ec
read -r SUBKIT_HOST_PORT SUBKIT_DB_PORT < <(python3 -c 'import socket; a,b=[socket.socket() for _ in range(2)]; a.bind(("127.0.0.1",0)); b.bind(("127.0.0.1",0)); print(a.getsockname()[1],b.getsockname()[1])')
export SUBKIT_HOST_PORT SUBKIT_DB_PORT
export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT"
export BIND_ADDRESS=127.0.0.1
export SUBKIT_BOOTSTRAP_KEY="$(openssl rand -hex 32)"
export SUBKIT_DB_PASSWORD="$(openssl rand -hex 32)"
export MASTER_KEY="$(openssl rand -hex 32)"
export NO_PROXY="localhost,127.0.0.1,${NO_PROXY:-}"
export no_proxy="$NO_PROXY"
mkdir -p "$runtime"/{release,extension,evidence,cli-home}
printf 'Evidence directory: %s\n' "$runtime/evidence"
cp -r "$shard/compose.cloud.yml" "$runtime/"
compose=(docker compose -p "$QA_PROJECT" -f "$runtime/release/docker-compose.yml" -f "$runtime/compose.cloud.yml")
cleanup() {
  run_status=$?
  trap - EXIT
  if [[ -f "$runtime/release/docker-compose.yml" ]]; then
    "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$runtime/evidence/container-final.jsonl" || true
    "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events > "$runtime/evidence/engine-events.jsonl" || true
    "${compose[@]}" down --volumes --remove-orphans > "$runtime/cleanup.raw" 2>&1 || run_status=1
    docker ps -aq --filter "label=com.docker.compose.project=$QA_PROJECT" | wc -l > "$runtime/evidence/remaining-containers.txt"
    docker volume ls -q --filter "label=com.docker.compose.project=$QA_PROJECT" | wc -l > "$runtime/evidence/remaining-volumes.txt"
    docker network ls -q --filter "label=com.docker.compose.project=$QA_PROJECT" | wc -l > "$runtime/evidence/remaining-networks.txt"
  fi
  du -sb "$runtime" | cut -f1 > "$runtime/evidence/shard-bytes-before-cleanup.txt"
  rm -rf -- "$runtime"/{release,extension,browser-profile,cli-extension,cli-home,compose.cloud.yml,cleanup.raw,compose.raw}
  exit "$run_status"
}
trap cleanup EXIT

assets=(SHA256SUMS docker-compose.yml engine_linux_x64 subkit-linux-x64 subkit-clipper.zip)
if [[ -n "${QA_CLIPPER_RELEASE_CACHE:-}" ]]; then
  for asset in "${assets[@]}"; do cp "$QA_CLIPPER_RELEASE_CACHE/$asset" "$runtime/release/$asset"; done
else
  gh release download "$QA_PIN_TAG" -R MikeBild/subkit -D "$runtime/release" -p SHA256SUMS -p docker-compose.yml -p engine_linux_x64 -p subkit-linux-x64 -p subkit-clipper.zip
fi
(
  cd "$runtime/release"
  sha256sum --check "$shard/release.sha256"
  chmod u+x engine_linux_x64 subkit-linux-x64
  ./subkit-linux-x64 --version
  ./engine_linux_x64 --version
) > "$runtime/evidence/release.txt"
unzip -oq "$runtime/release/subkit-clipper.zip" -d "$runtime/extension"
HOME="$runtime/cli-home" "$runtime/release/subkit-linux-x64" clipper install --engine-url "$QA_BASE" --dir "$runtime/cli-extension" --no-open > "$runtime/cli-install.tmp"
rm "$runtime/cli-install.tmp"
for name in manifest.json capture.js service-worker.js popup.js; do
  cmp "$runtime/extension/$name" "$runtime/cli-extension/$name"
  printf 'CLI-installed %s matches ZIP\n' "$name" >> "$runtime/evidence/release.txt"
done
npm_config_cache="$runtime/npm-cache" npm ci --prefix qa --no-audit --no-fund >/dev/null
rm -rf -- "$runtime/npm-cache"
TIMEFORMAT='elapsed_s=%R user_cpu_s=%U system_cpu_s=%S'
{ time SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up --detach --wait --wait-timeout 420 > "$runtime/compose.raw" 2>&1; } 2> "$runtime/evidence/start-time.txt"
rm "$runtime/compose.raw"
engine=$("${compose[@]}" ps -q engine)
{
  printf 'worker_host_hash='
  hostname | tr -d '\n' | sha256sum | cut -d' ' -f1
  uname -sm
  "${CHROMIUM_BIN:-/usr/bin/chromium}" --version
  docker inspect --format '{{.Config.Image}} {{.Image}}' "$engine"
  docker exec "$engine" sha256sum /usr/local/bin/engine.bin
  docker exec "$engine" /usr/local/bin/engine.bin --version
  curl -fsS "$QA_BASE/install/clipper.zip" | sha256sum
  curl -fsS "$QA_BASE/ready"
  printf '\n'
} > "$runtime/evidence/runtime.txt"
grep -F '96bc6c1741719cb40950b0d36c5acfb7739924a89aa0d8d4fb7f23a7af7a1bbd' "$runtime/evidence/runtime.txt" >/dev/null
grep -F 'd056d0db350f0d8afbec442ec991e10ca83cfdea5a415725e5e4706ea4fc8f18' "$runtime/evidence/runtime.txt" >/dev/null
mapfile -t containers < <("${compose[@]}" ps -q)
{ time node "$shard/journey.mjs"; } 2> "$runtime/evidence/journey-time.txt" &
journey_pid=$!
while kill -0 "$journey_pid" 2>/dev/null; do
  docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.NetIO}} {{.BlockIO}}' "${containers[@]}" >> "$runtime/evidence/container-samples.txt"
  sleep 2
done
wait "$journey_pid"
