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
project="subkit-operator-maintenance-${runtime##*.}"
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
    python3 "$root/qa/cloud/audit-engine-evidence.py" <"$runtime/engine.private.log" >"$output/engine-http.jsonl" || status=1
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
cli="$runtime/subkit"
curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$tag/subkit-linux-x64" -o "$cli"
cli_digest=$(jq -er '.asset_digests["subkit-linux-x64"] | sub("^sha256:"; "")' "$runtime/evidence/release.json")
printf '%s  %s\n' "$cli_digest" "$cli" | sha256sum -c -
chmod 700 "$cli"
"$cli" --version >"$output/cli-version.txt"
bash "$root/qa/lib/cli-subject-version.sh" "$(cat "$output/cli-version.txt")"
export QA_OPERATOR_CLI="$cli"
chmod 700 "$binary"
"${compose[@]}" up -d --wait --wait-timeout 90 postgres
cd "$runtime"
mkdir "$runtime/objects"
mkfifo "$runtime/launcher-input"
exec 9<>"$runtime/launcher-input"
openssl rand -hex 32 >"$runtime/launch-secret"
export QA_BASE="http://127.0.0.1:$port" QA_OPERATOR_PROJECT="$project"
export QA_OPERATOR_RUNTIME="$runtime" QA_OPERATOR_OUTPUT="$output"

start_engine() {
  env -i TZ=Etc/UTC PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
    NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
    DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
    MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=mock \
    SUBKIT_LOCAL_PORT="$port" SUBKIT_DEPLOYMENT_MODE=local_workspace OBJECT_STORAGE_BACKEND=filesystem OBJECT_STORAGE_ROOT="${1:-$runtime/objects}" \
    "$binary" <"$runtime/launcher-input" 9>&- >>engine.private.log 2>&1 &
  pid=$!
  export QA_OPERATOR_PID="$pid"
  if [[ -z "${1:-}" ]]; then
    printf '{"launch_secret":"%s"}\n' "$(cat "$runtime/launch-secret")" >&9
  fi
  for _ in $(seq 1 45); do
    if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then return; fi
    kill -0 "$pid"
    sleep 1
  done
  return 1
}

cp evidence/release.json "$output/release.json"
sha256sum "$binary" | cut -d' ' -f1 >"$output/engine-sha256.txt"
start_engine
node "$root/qa/exploratory/operator-maintenance/journey.mjs" before-restart
if [[ -n "${QA_OPERATOR_LOG_ONLY:-}" ]]; then exit 0; fi
stop_started=$(date +%s)
kill -TERM "$pid"
for _ in $(seq 1 155); do
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
forced=false
if kill -0 "$pid" 2>/dev/null; then
  forced=true
  kill -KILL "$pid"
fi
stop_exit=0
wait "$pid" || stop_exit=$?
pid=
jq -n --argjson exit "$stop_exit" --argjson operatorForced "$forced" \
  --argjson elapsedSeconds "$(($(date +%s)-stop_started))" \
  '{exit:$exit,operatorForced:$operatorForced,elapsedSeconds:$elapsedSeconds}' > "$runtime/stop.json"

start_engine "$runtime/nonexistent-parent/objects" 2>/dev/null || true
invalid_exit=0
if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid"; fi
wait "$pid" || invalid_exit=$?
pid=
printf '%s\n' "$invalid_exit" > "$runtime/invalid-exit"
rm -f "$runtime/launcher-input"
mkfifo "$runtime/launcher-input"
exec 9<>"$runtime/launcher-input"
start_engine
node "$root/qa/exploratory/operator-maintenance/journey.mjs" after-restart
