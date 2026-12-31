#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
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
harness=(qa/exploratory/vault-concurrent-audit/{run.sh,journey.mjs,expected.json})
git -C "$root" diff --quiet HEAD -- "${harness[@]}"
for file in "${harness[@]}"; do git -C "$root" cat-file -e "HEAD:$file"; done
(cd "$root" && sha256sum "${harness[@]}") >"$output/harness-sha256.txt"
hostname | sha256sum | cut -d' ' -f1 >"$output/host-sha256.txt"
runtime=$(mktemp -d)
project="subkit-vault-audit-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
cleanup() {
  local status=$?
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  if [[ -f "$runtime/ports.yml" ]]; then
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  fi
  df -Pk "$output" | awk 'NR==2 {print $4}' >"$output/free-kib-after.txt"
  date -u +%FT%TZ >"$output/end.txt"
  rm -rf "$runtime"
  if [ -s "$output/cleanup-residual.txt" ]; then status=1; fi
  printf '%s\n' "$status" >"$output/exit-code.txt"
  exit "$status"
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
: "${QA_RELEASE:?resolved signed release required}"
tag=$(jq -er .tag <<<"$QA_RELEASE")
GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
binary="$runtime/engine_linux_x64"
if [ -n "${QA_VAULT_BUSINESS_ENGINE_BINARY:-}" ]; then
  cp -- "$QA_VAULT_BUSINESS_ENGINE_BINARY" "$binary"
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
export QA_VAULT_BUSINESS_CLI="$cli"
chmod 700 "$binary"
cat >"$runtime/ports.yml" <<YAML
services:
  object-store:
    ports:
      - "127.0.0.1:$s3_port:9000"
    healthcheck:
      interval: 2s
YAML
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
cd "$runtime"
engine_log=engine.private.log
if [[ "${QA_VAULT_BUSINESS_NO_ENGINE_LOG:-0}" == 1 ]]; then engine_log=/dev/null; fi
env -i TZ="${QA_VAULT_BUSINESS_ENGINE_TZ:-Europe/Berlin}" PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
  DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
  MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=mock SUBKIT_ALLOW_MOCK=1 \
  OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
  OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
  "$binary" >"$engine_log" 2>&1 &
pid=$!
export QA_BASE="http://127.0.0.1:$port" QA_VAULT_BUSINESS_POSTGRES="$project-postgres-1"
for _ in $(seq 1 50); do
  if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  kill -0 "$pid"
  sleep 1
done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
cp evidence/release.json "$output/release.json"
sha256sum "$binary" | cut -d' ' -f1 >"$output/engine-sha256.txt"
export QA_VAULT_BUSINESS_OUTPUT="$output"
result=0
node "$root/qa/exploratory/vault-concurrent-audit/journey.mjs" || result=$?
if [[ "$engine_log" != /dev/null ]]; then
  python3 "$root/qa/evidence.py" events <"$engine_log" >"$output/engine-events.jsonl"
fi
exit "$result"
