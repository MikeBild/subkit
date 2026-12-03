#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
date -u +%FT%TZ >"$output/start.txt"
df -Pk "$output" | awk 'NR==2 {print $4}' >"$output/free-kib-before.txt"
git -C "$root" rev-parse HEAD >"$output/qa-commit.txt"
hostname | sha256sum | cut -d' ' -f1 >"$output/host-sha256.txt"
runtime=$(mktemp -d)
project="subkit-operator-storage-diagnosis-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml")
pid=
cleanup() {
  local status=$?
  if [[ -n "$pid" ]]; then
    kill -KILL "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  if [[ -f "$runtime/evidence/docker-compose.yml" ]]; then
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  if [[ -f "$runtime/engine.private.log" ]]; then
    python3 "$root/qa/evidence.py" events <"$runtime/engine.private.log" >"$output/engine-events.jsonl" || true
  fi
  df -Pk "$output" | awk 'NR==2 {print $4}' >"$output/free-kib-after.txt"
  date -u +%FT%TZ >"$output/end.txt"
  rm -rf "$runtime"
  if [ -s "$output/cleanup-residual.txt" ]; then status=1; fi
  printf '%s\n' "$status" >"$output/exit-code.txt"
  exit "$status"
}
trap cleanup EXIT
read -r port SUBKIT_DB_PORT < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b:
    for item in (a, b):
        item.bind(("127.0.0.1", 0))
    print(*(item.getsockname()[1] for item in (a, b)))
PY
)
export SUBKIT_DB_PORT SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
bootstrap=$(openssl rand -hex 32)
master=$(openssl rand -hex 32)
printf '%s' "$bootstrap" >"$runtime/bootstrap-token"
cd "$root"
export QA_RUNTIME="$runtime"
: "${QA_RELEASE:?resolved signed release required}"
tag=$(jq -er .tag <<<"$QA_RELEASE")
GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
binary="$runtime/engine_linux_x64"
if [ -n "${QA_OPERATOR_ENGINE_BINARY:-}" ]; then
  cp -- "$QA_OPERATOR_ENGINE_BINARY" "$binary"
else
  curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$tag/engine_linux_x64" -o "$binary"
fi
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
chmod 700 "$binary"
"${compose[@]}" up -d --wait --wait-timeout 90 postgres
cd "$runtime"
export QA_OPERATOR_RUNTIME="$runtime" QA_OPERATOR_OUTPUT="$output" QA_STORAGE_BINARY="$binary"
export QA_STORAGE_DB_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit"
export QA_STORAGE_PORT="$port" QA_STORAGE_MASTER="$master"
cp evidence/release.json "$output/release.json"
sha256sum "$binary" | cut -d' ' -f1 >"$output/engine-sha256.txt"
node "$root/qa/exploratory/operator-storage-diagnosis/journey.mjs"
