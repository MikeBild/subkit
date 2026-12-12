#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
mode=${2:?Supply outage, streak, causes, merged, fast, calendar, pagination, offset, pause_hold, timeout_remedy, interval_exclusion, timeout_attention, calendar_forecast, interval_validation, timezone_validation, upsert_audit, write_timeout, input_edit_cadence, calendar_input_edit, revision_schedule_input revision_schedule_zone, calendar_german or late_threshold}
[[ "$mode" == outage || "$mode" == streak || "$mode" == causes || "$mode" == merged || "$mode" == fast || "$mode" == calendar || "$mode" == pagination || "$mode" == offset || "$mode" == pause_hold || "$mode" == timeout_remedy || "$mode" == interval_exclusion || "$mode" == timeout_attention || "$mode" == calendar_forecast || "$mode" == interval_validation || "$mode" == timezone_validation || "$mode" == upsert_audit || "$mode" == write_timeout || "$mode" == input_edit_cadence || "$mode" == calendar_input_edit || "$mode" == revision_schedule_input || "$mode" == revision_schedule_zone || "$mode" == calendar_german || "$mode" == late_threshold ]]
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
commit=$(git -C "$root" rev-parse HEAD)
files=(qa/scheduler-recovery/run.sh qa/scheduler-recovery/journey.mjs
  qa/scheduler-recovery/contracts.json qa/scheduler-recovery/check-engine-evidence.py
  qa/cloud/audit-engine-evidence.py qa/release.py qa/provider-suites/compose-teardown.sh)
git -C "$root" diff --exit-code "$commit" -- "${files[@]}"
for path in "${files[@]}"; do git -C "$root" cat-file -e "$commit:$path"; done
printf '%s\n' "$commit" >"$output/qa-commit.txt"
(cd "$root" && sha256sum "${files[@]}") >"$output/harness-sha256.txt"
jq -e --arg mode "$mode" '.[$mode]' "$root/qa/scheduler-recovery/contracts.json" >"$output/contract.json"
export QA_CONTRACT_PATH="$output/contract.json"
runtime=$(mktemp -d)
project="subkit-scheduler-recovery-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
cleanup() {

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
release=$QA_PIN_RELEASE_JSON
export QA_RELEASE=${QA_RELEASE:-$release}
tag=$(jq -er .tag <<<"$QA_RELEASE")
export QA_RELEASE_TAG="$tag"
GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
binary="$runtime/engine_linux_x64"
if [[ -n "${QA_AUDIT_ENGINE_CACHE:-}" ]]; then cp -- "$QA_AUDIT_ENGINE_CACHE" "$binary"; else
  curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$tag/engine_linux_x64" -o "$binary"
fi
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
chmod 700 "$binary"
cat >"$runtime/ports.yml" <<YAML
services:
  object-store:
    ports:
      - "127.0.0.1:$s3_port:9000"
YAML
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
"${compose[@]}" run --rm --no-deps object-store-init
cd "$runtime"
export QA_BASE="http://127.0.0.1:$port"
export QA_ENGINE="$binary" QA_MODE="$mode"
export QA_DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit"
export QA_OBJECT_STORAGE_SECRET_ACCESS_KEY=$(qa_compose_object_store_secret "${compose[@]}")
export QA_OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port"
export QA_MASTER_KEY="$master"
: >engine.private.log
result=0
started=$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)
node "$root/qa/scheduler-recovery/journey.mjs" || result=$?
finished=$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)
python3 "$root/qa/cloud/audit-engine-evidence.py" <engine.private.log >evidence/engine.jsonl
if [[ -f evidence/result.json ]]; then
  python3 "$root/qa/scheduler-recovery/check-engine-evidence.py" evidence/engine.jsonl \
    evidence/result.json evidence/evidence-check.json "$started" "$finished" || result=1
fi
for artifact in evidence/engine.jsonl evidence/release.json evidence/result.json evidence/evidence-check.json evidence/*.png; do
  if [ -f "$artifact" ]; then cp "$artifact" "$output/"; fi
done
exit "$result"
