#!/usr/bin/env bash
# Bulk-retestable launcher for QA-2 (features/QA-2-branding-wordmark-name-visible/spec.md), built from
# qa/lib/launcher-template.sh: signed Engine and signed CLI of the pinned release, journey.mjs,
# verify-log.py. The fixture logos come from the reference harness qa/exploratory/branding/.
# Database: the release's Compose Postgres, or QA_EXTERNAL_DATABASE_URL (sofakit factory jobs).
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
cd "$(git rev-parse --show-toplevel)"
source qa/lib/database.sh
export QA_CLOUDFLARE_DIR="$PWD/qa/exploratory/branding-wordmark-name-visible"
export QA_RUNTIME
QA_RUNTIME=$(mktemp -d "$PWD/../cloudflare-runtime.XXXXXX")
export QA_RESULTS=${1:?Supply a reserved evidence directory}
reservation=${2:-$QA_RESULTS/reservation.json}
[[ -f "$reservation" && ! -e "$QA_RESULTS/result.json" ]]
mkdir -p "$QA_RESULTS"
export GITHUB_OUTPUT="$QA_RUNTIME/release-output"
export QA_RELEASE_CACHE="$QA_RUNTIME/assets"
mkdir -p "$QA_RELEASE_CACHE"
git diff --exit-code HEAD -- "$QA_CLOUDFLARE_DIR" qa/release.py
git rev-parse HEAD > "$QA_RESULTS/qa-commit.txt"
sha256sum qa/exploratory/branding-wordmark-name-visible/{local.sh,journey.mjs,verify-log.py} qa/exploratory/branding/{light.jpg,dark.jpg} qa/release.py qa/release-public-key.pem qa/release-pin.sh qa/lib/database.sh qa/lib/reset-database.mjs qa/provider-suites/compose-teardown.sh > "$QA_RESULTS/harness.sha256"
export QA_ZONE_TOKEN
QA_ZONE_TOKEN=$(openssl rand -hex 32)
export SUBKIT_BOOTSTRAP_KEY SUBKIT_DB_PASSWORD MASTER_KEY
SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
MASTER_KEY=$(openssl rand -hex 32)
export SUBKIT_HOST_PORT=0 SUBKIT_DB_PORT=0 BIND_ADDRESS=127.0.0.1
project="qa-branding-wordmark-name-visible-$(openssl rand -hex 6)"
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
  if [[ -n "${QA_DATABASE_MODE:-}" ]]; then
    qa_database_down "$project" "$QA_RESULTS/teardown.json" "${compose[@]}"
    [[ $QA_PROVIDER_CLEANUP_VERIFIED == true && $QA_PROVIDER_REMAINING_RESOURCES == 0 ]]
  else
    printf '%s\n' '{"database_started":false}' > "$QA_RESULTS/teardown.json"
  fi
  rm -r -- "$QA_RUNTIME"
  test ! -e "$QA_RUNTIME"
}
trap cleanup EXIT
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
cp "$QA_RUNTIME/evidence/release.json" "$QA_RESULTS/release.json"
[[ $(jq -er .product_commit "$QA_RESULTS/release.json") == "$QA_PIN_COMMIT" ]]
[[ $(jq -er .release.commit "$reservation") == "$QA_PIN_COMMIT" ]]
export SUBKIT_IMAGE="$QA_PIN_ENGINE_IMAGE"
expected=$(jq -er '.asset_digests.engine_linux_x64 | sub("^sha256:"; "")' "$QA_RESULTS/release.json")
binary="$QA_RUNTIME/engine_linux_x64"
curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/$QA_PIN_TAG/engine_linux_x64" -o "$binary"
printf '%s  %s\n' "$expected" "$binary" | sha256sum -c -
chmod 700 "$binary"
printf '%s\n' "$expected" > "$QA_RESULTS/engine-binary.sha256"
qa_database_up "$project" "$QA_RESULTS" "${compose[@]}"
jq -n --arg db "$QA_DATABASE_MODE" '{engine:"signed standalone Linux binary",storage:"filesystem",deployment:"local_workspace",database:(if $db == "external" then "external session-pooled Postgres, emptied before and after" else "isolated release Compose Postgres" end)}' > "$QA_RESULTS/runtime.json"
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
(
  cd "$QA_RUNTIME"
  exec env -i PATH="$PATH" HOME="$QA_RUNTIME/home" CONFIGURATION_DIRECTORY="$QA_RUNTIME/config" STATE_DIRECTORY="$QA_RUNTIME/state" \
    NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" SUBKIT_DEPLOYMENT_MODE=local_workspace SUBKIT_LOCAL_PORT="$port" \
    DATABASE_URL="$QA_DATABASE_URL" MASTER_KEY="$MASTER_KEY" \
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
export QA_RELEASE QA_CLI
QA_RELEASE=$(jq -c . "$QA_RESULTS/release.json")
python3 qa/release.py download subkit-linux-x64
QA_CLI="$QA_RUNTIME/subkit-linux-x64"
chmod 700 "$QA_CLI"
"$QA_CLI" --version > "$QA_RESULTS/cli-version.txt"
[[ $(cat "$QA_RESULTS/cli-version.txt") == "$QA_PIN_VERSION" ]]
sha256sum "$QA_CLI" | cut -d ' ' -f1 > "$QA_RESULTS/cli-binary.sha256"
node "$QA_CLOUDFLARE_DIR/journey.mjs"
python3 "$QA_CLOUDFLARE_DIR/verify-log.py" "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
rm -- "$QA_RUNTIME/engine.raw"
