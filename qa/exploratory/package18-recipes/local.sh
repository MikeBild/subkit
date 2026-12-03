#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
source qa/provider-suites/compose-teardown.sh
export QA_CLOUDFLARE_DIR="$PWD/qa/exploratory/package18-recipes"
export QA_RUNTIME
QA_RUNTIME=$(mktemp -d "$PWD/../cloudflare-runtime.XXXXXX")
export QA_RESULTS=${1:?Supply a reserved evidence directory}
reservation=${2:-$QA_RESULTS/reservation.json}
[[ -f "$reservation" && ! -e "$QA_RESULTS/result.json" ]]
mkdir -p "$QA_RESULTS"
export GITHUB_OUTPUT="$QA_RUNTIME/release-output"
export QA_RELEASE_CACHE="$PWD/../package18-asset-cache"
git diff --exit-code HEAD -- "$QA_CLOUDFLARE_DIR" qa/release.py
git rev-parse HEAD > "$QA_RESULTS/qa-commit.txt"
sha256sum qa/exploratory/package18-recipes/{local.sh,fixture.mjs,journey.mjs,verify-log.py,round-three.mjs,round-four.mjs} qa/release.py qa/provider-suites/compose-teardown.sh > "$QA_RESULTS/harness.sha256"
export QA_ZONE_TOKEN
QA_ZONE_TOKEN=$(openssl rand -hex 32)
export SUBKIT_BOOTSTRAP_KEY SUBKIT_DB_PASSWORD MASTER_KEY
SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
MASTER_KEY=$(openssl rand -hex 32)
export SUBKIT_HOST_PORT=0 SUBKIT_DB_PORT=0 BIND_ADDRESS=127.0.0.1
project="qa-pkg18-local-$(openssl rand -hex 6)"
compose=(docker compose -p "$project" -f "$QA_RUNTIME/evidence/docker-compose.yml")
engine_pid=
fixture_pid=
cleanup() {
  local remaining=0
  for child in "$engine_pid" "$fixture_pid"; do
    if [[ -n "$child" ]]; then
      kill "$child" 2>/dev/null || true
      wait "$child" 2>/dev/null || true
      if kill -0 "$child" 2>/dev/null; then remaining=$((remaining + 1)); fi
    fi
  done
  printf '{"remaining_processes":%d}\n' "$remaining" > "$QA_RESULTS/process-teardown.json"
  [[ $remaining == 0 ]]
  if [[ -f "$QA_RUNTIME/evidence/docker-compose.yml" ]]; then
    qa_provider_compose_teardown "$project" "$QA_RESULTS/teardown.json" "${compose[@]}"
    [[ $QA_PROVIDER_CLEANUP_VERIFIED == true && $QA_PROVIDER_REMAINING_RESOURCES == 0 ]]
  else
    printf '%s\n' '{"compose_started":false}' > "$QA_RESULTS/teardown.json"
  fi
}
trap cleanup EXIT
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
cp "$QA_RUNTIME/evidence/release.json" "$QA_RESULTS/release.json"
[[ $(jq -r .product_commit "$QA_RESULTS/release.json") == "$QA_PIN_COMMIT" ]]
export SUBKIT_IMAGE
SUBKIT_IMAGE=$(jq -r .engine_image "$QA_RESULTS/release.json")
binary="$QA_RELEASE_CACHE/engine_linux_x64"
expected=$(jq -er '.asset_digests.engine_linux_x64 | sub("^sha256:"; "")' "$QA_RESULTS/release.json")
if [[ ! -f "$binary" ]]; then
  curl -fsSL --retry 2 https://github.com/MikeBild/subkit/releases/download/${QA_PIN_TAG}/engine_linux_x64 -o "$QA_RUNTIME/engine-download"
  printf '%s  %s\n' "$expected" "$QA_RUNTIME/engine-download" | sha256sum -c -
  mv "$QA_RUNTIME/engine-download" "$binary"
fi
printf '%s  %s\n' "$expected" "$binary" | sha256sum -c -
chmod 700 "$binary"
printf '%s\n' "$expected" > "$QA_RESULTS/engine-binary.sha256"
printf '%s\n' '{"engine":"signed standalone Linux binary","storage":"filesystem","deployment":"local_workspace","database":"isolated release Compose Postgres"}' > "$QA_RESULTS/runtime.json"
"${compose[@]}" up -d --wait --wait-timeout 90 postgres
db_address=$("${compose[@]}" port postgres 5432)
read -r port fixture_port < <(python3 - <<'PORTS'
import socket
with socket.socket() as a, socket.socket() as b:
    a.bind(('127.0.0.1', 0))
    b.bind(('127.0.0.1', 0))
    print(a.getsockname()[1], b.getsockname()[1])
PORTS
)
mkdir -p "$QA_RUNTIME"/{home,state,config}
export QA_BASE="http://127.0.0.1:$port" QA_RECEIVER="http://127.0.0.1:$fixture_port"
export QA_FIXTURE_ORIGIN="$QA_RECEIVER"
export QA_LOCAL_LAUNCH="$QA_RUNTIME/launch-secret"
openssl rand -hex 32 > "$QA_LOCAL_LAUNCH"
mkfifo -m 600 "$QA_RUNTIME/launcher.stdin"
exec 9<>"$QA_RUNTIME/launcher.stdin"
QA_FIXTURE_HOST=127.0.0.1 QA_FIXTURE_PORT="$fixture_port" node "$QA_CLOUDFLARE_DIR/fixture.mjs" > "$QA_RUNTIME/fixture.raw" 2>&1 &
fixture_pid=$!
(
  cd "$QA_RUNTIME"
  exec env -i PATH="$PATH" HOME="$QA_RUNTIME/home" CONFIGURATION_DIRECTORY="$QA_RUNTIME/config" STATE_DIRECTORY="$QA_RUNTIME/state" \
    NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" SUBKIT_DEPLOYMENT_MODE=local_workspace SUBKIT_LOCAL_PORT="$port" \
    DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@$db_address/subkit" MASTER_KEY="$MASTER_KEY" \
    SUBKIT_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY" OBJECT_STORAGE_BACKEND=filesystem \
    OBJECT_STORAGE_ROOT="$QA_RUNTIME/objects" "$binary"
) <"$QA_RUNTIME/launcher.stdin" 9>&- > "$QA_RUNTIME/engine.raw" 2>&1 &
engine_pid=$!
printf '{"launch_secret":"%s"}\n' "$(cat "$QA_LOCAL_LAUNCH")" >&9
for attempt in {1..60}; do
  if curl -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  kill -0 "$engine_pid"
  sleep 1
done
curl -fsS "$QA_BASE/ready" >/dev/null
curl -fsS "$QA_RECEIVER/state" >/dev/null
if [[ $QA_RECIPE_MODE == filing-retry ]]; then
  export QA_RELEASE QA_CLI
  QA_RELEASE=$(jq -c . "$QA_RESULTS/release.json")
  python3 qa/release.py download subkit-linux-x64
  QA_CLI="$QA_RUNTIME/subkit-linux-x64"
  chmod 700 "$QA_CLI"
  "$QA_CLI" --version > "$QA_RESULTS/cli-version.txt"
  [[ $(cat "$QA_RESULTS/cli-version.txt") == "$QA_PIN_VERSION" ]]
  sha256sum "$QA_CLI" | cut -d ' ' -f1 > "$QA_RESULTS/cli-binary.sha256"
fi
node "$QA_CLOUDFLARE_DIR/journey.mjs"
python3 "$QA_CLOUDFLARE_DIR/verify-log.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
