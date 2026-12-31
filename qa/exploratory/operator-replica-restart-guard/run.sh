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
git -C "$root" rev-parse HEAD >"$output/qa-commit.txt"
runtime=$(mktemp -d)
project="subkit-operator-replica-restart-guard-${runtime##*.}"
project=${project,,}
peer="$project-peer"
mkdir "$runtime/docker"
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml")
cleanup() {
  local status=$?
  if [[ -f "$runtime/evidence/docker-compose.yml" ]]; then
    docker logs "$peer" >"$runtime/peer.log" 2>&1 || true
    "${compose[@]}" logs --no-color --no-log-prefix engine >"$runtime/primary.log" 2>&1 || true
    for replica in primary peer; do
      python3 "$root/qa/evidence.py" events <"$runtime/$replica.log" >"$output/$replica-events.jsonl" || true
    done
    docker rm -f "$peer" >/dev/null 2>&1 || true
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  date -u +%FT%TZ >"$output/end.txt"
  rm -rf "$runtime"
  printf '%s\n' "$status" >"$output/exit-code.txt"
  exit "$status"
}
trap cleanup EXIT
read -r SUBKIT_HOST_PORT peer_port SUBKIT_DB_PORT < <(python3 - <<'PY'
import socket
with socket.socket() as primary, socket.socket() as peer, socket.socket() as postgres:
    for s in primary, peer, postgres:
        s.bind(('127.0.0.1',0))
    print(*(s.getsockname()[1] for s in (primary,peer,postgres)))
PY
)
export SUBKIT_HOST_PORT SUBKIT_DB_PORT SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
export SUBKIT_BOOTSTRAP_KEY="$(openssl rand -hex 32)" MASTER_KEY="$(openssl rand -hex 32)"
printf '%s' "$SUBKIT_BOOTSTRAP_KEY" >"$runtime/bootstrap-token"
cd "$root"
export QA_RUNTIME="$runtime"
: "${QA_RELEASE:?resolved signed release required}"
GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
export SUBKIT_IMAGE="$(jq -er .engine_image "$runtime/evidence/release.json")"
cp "$runtime/evidence/release.json" "$output/release.json"
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 180 engine
"${compose[@]}" run -d --no-deps --name "$peer" -p "127.0.0.1:$peer_port:3000" -e SUBKIT_REPLICA_ID=peer engine >/dev/null
export QA_BASE="http://127.0.0.1:$SUBKIT_HOST_PORT" QA_PEER_BASE="http://127.0.0.1:$peer_port"
for _ in $(seq 1 70); do
  if curl --noproxy '*' -fsS "$QA_PEER_BASE/ready" >/dev/null 2>&1; then break; fi
  sleep 1
done
curl --noproxy '*' -fsS "$QA_PEER_BASE/ready" >/dev/null
export QA_OPERATOR_OUTPUT="$output" QA_REPLICA_PROJECT="$project" QA_REPLICA_PEER="$peer"
cd "$runtime"
node "$root/qa/exploratory/operator-replica-restart-guard/journey.mjs"
