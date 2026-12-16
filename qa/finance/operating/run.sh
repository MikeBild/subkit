#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$root"
: "${QA_RELEASE:?runner must supply an already resolved published release}"
tag=$(python3 -c 'import json,sys; value=json.loads(sys.argv[1]); tag=value.get("tag"); assert isinstance(tag,str) and tag.startswith("v"); print(tag)' "$QA_RELEASE")
if [ -n "${QA_RELEASE_TAG:-}" ] && [ "$QA_RELEASE_TAG" != "$tag" ]; then echo "QA_RELEASE_TAG differs from resolved QA_RELEASE tag" >&2; exit 77; fi
export QA_RELEASE_TAG="$tag"
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
runtime=$(mktemp -d)
project="subkit-usage-operating-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,docker}
printf '{}\n' > "$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
assets="$runtime/evidence"
GITHUB_OUTPUT="$runtime/resolved.out" QA_RUNTIME="$runtime" python3 "$root/qa/release.py" resolve
compose=(docker compose -p "$project" -f "$assets/docker-compose.yml" -f "$runtime/ports.yml")
engine_pid=
provider_pid=
started=$(date +%s)
cleanup() {
  local status=$? down=0 remaining
  set +e
  for pid in "$engine_pid" "$provider_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; fi
  done
  if [[ -f "$runtime/engine.log" ]]; then python3 "$root/qa/evidence.py" events < "$runtime/engine.log" > "$output/engine.jsonl"; fi
  if [[ -f "$runtime/ports.yml" ]]; then
    "${compose[@]}" down --volumes --remove-orphans || down=$?
  fi
  { docker ps -aq --filter "label=com.docker.compose.project=$project"
    docker volume ls -q --filter "label=com.docker.compose.project=$project"
    docker network ls -q --filter "label=com.docker.compose.project=$project"; } > "$output/cleanup-residual.txt"
  remaining=$(wc -l < "$output/cleanup-residual.txt")
  printf '{"compose_down_exit":%s,"remaining_project_resources":%s}\n' "$down" "$remaining" > "$output/teardown.json"
  if (( down || remaining )); then status=1; fi
  printf '{"wall_seconds":%s,"exit_code":%s}\n' "$(( $(date +%s) - started ))" "$status" > "$output/runtime.json"
  rm -rf "$runtime"
  exit "$status"
}
trap cleanup EXIT
for asset in docker-compose.yml engine_linux_x64 SHA256SUMS SHA256SUMS.sig; do
  if [[ ! -f "$assets/$asset" ]]; then
    curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/$tag/$asset" -o "$assets/$asset"
  fi
done
openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-$root/qa/release-public-key.pem}" -rawin -in "$assets/SHA256SUMS" -sigfile "$assets/SHA256SUMS.sig"
(cd "$assets" && grep -E '  (docker-compose.yml|engine_linux_x64)$' SHA256SUMS | sha256sum -c -)
cp "$assets/SHA256SUMS" "$assets/SHA256SUMS.sig" "$output/"
install -m 700 "$assets/engine_linux_x64" "$runtime/engine"
read -r port SUBKIT_DB_PORT s3_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b, socket.socket() as c:
    for item in (a, b, c):
        item.bind(("127.0.0.1", 0))
    print(*(item.getsockname()[1] for item in (a, b, c)))
PY
)
export SUBKIT_DB_PORT SUBKIT_DB_PASSWORD="$(openssl rand -hex 20)"
export QA_BASE="http://127.0.0.1:$port" QA_USAGE_OUTPUT="$output"
export QA_USAGE_ENGINE_SHA="$(sha256sum "$runtime/engine" | cut -d' ' -f1)"
export QA_USAGE_MACHINE_SHA="$(sha256sum /etc/machine-id | cut -d' ' -f1)"
export QA_USAGE_BOOTSTRAP=$(openssl rand -hex 32)
cat > "$runtime/ports.yml" <<YAML
services:
  object-store:
    ports:
      - "127.0.0.1:$s3_port:9000"
YAML
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
node "$root/qa/finance/operating/provider.mjs" "$runtime/provider-port" "$output/provider-journal.jsonl" > "$runtime/provider.log" 2>&1 &
provider_pid=$!
for _ in $(seq 1 20); do
  if [[ -s "$runtime/provider-port" ]]; then break; fi
  kill -0 "$provider_pid"
  sleep 1
done
export QA_USAGE_PROVIDER="http://127.0.0.1:$(cat "$runtime/provider-port")"
provider_url="$QA_USAGE_PROVIDER/v1"
printf '{"egress":{"provider_hosts_extra":["127.0.0.1"]},"llm":{"providers":{"openai":{"base_url":"%s"}}}}\n' "$provider_url" > "$runtime/config/subkit.config.json"
cd "$runtime"
env -i TZ=UTC PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
  DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
  MASTER_KEY="$(openssl rand -hex 32)" SUBKIT_BOOTSTRAP_KEY="$QA_USAGE_BOOTSTRAP" \
  LLM_PROVIDER=openai OPENAI_BASE_URL="$provider_url" OPENAI_API_KEY=synthetic-offline \
  OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
  OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
  "$runtime/engine" > "$runtime/engine.log" 2>&1 &
engine_pid=$!
for _ in $(seq 1 50); do
  if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$engine_pid" 2>/dev/null; then
    python3 - "$runtime/engine.log" <<'PYLOG'
import json
import re
import sys
for line in open(sys.argv[1]):
    try:
        event = json.loads(line)
    except ValueError:
        continue
    if event.get("level") != "fatal":
        continue
    detail = {k: event[k] for k in ("action", "msg", "error") if k in event}
    print(re.sub(r"(?:postgres(?:ql)?|https?)://[^\s\"']+|[a-f0-9]{32,}",
                 "[redacted]", str(detail))[:1800], file=sys.stderr)
PYLOG
    exit 1
  fi
  sleep 1
done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
result=0
node "$root/qa/finance/operating/journey.mjs" || result=$?
python3 - "$output/observations.json" "$output/spec-results.json" "$tag" <<'PYRESULTS'
import json, sys
from pathlib import Path
source,destination=map(Path,sys.argv[1:3]); tag=sys.argv[3]
mapping={"reconcile-selected-workflow-against-overall":"usage-reconcile-workflow-and-workspace","reconcile-model-breakdown-and-run-detail":"usage-reconcile-model-groups-and-run-detail","distinguish-priced-and-unpriced-usage":"usage-disclose-unpriced-model","correct-rate-and-reconcile-history-with-new-usage":"usage-refresh-open-history-after-rate-save","accounting-consumer-opens-filtered-usage-export":"usage-accounting-consumer-read-selected-csv"}
report=json.loads(source.read_text()); rows={x.get("id"):x for x in report.get("goals",[]) if isinstance(x,dict)}
cases=[]
def known_rate_refresh_defect(actual):
    settings = actual.get("settings") or {}
    historical = actual.get("historical_after") or {}
    before_reload = (actual.get("sheet_before_reload") or "").splitlines()
    after_reload = (actual.get("sheet_after_reload") or "").splitlines()
    return (
        actual.get("write_http") == 200
        and settings.get("model") == "usage-meter-a"
        and settings.get("input_per_mtok") == 15
        and settings.get("output_per_mtok") == 30
        and (historical.get("cost") or {}).get("amount") == 2.7
        and "$1.80" in before_reload and "$2.70" not in before_reload
        and "$2.70" in after_reload and "$1.80" not in after_reload
    )

for short,case_id in mapping.items():
    row=rows.get(short)
    if not isinstance(row, dict):
        raw, actual, status = "missing", {"outcome_status": "missing"}, "blocked"
        stage = (report.get("setup_error") or {}).get("stage")
        if stage in ("bootstrap", "browser-start", "cockpit-login", "approve-fixture-workflows",
                     "initial-workloads", "usage-breakdown"):
            actual["stopped_at"] = stage
    else:
        raw=row.get("status", "missing")
        actual=dict(row.get("actual") or {})
        if raw == "passed":
            status = "passed" if actual else "blocked"
        elif raw == "needs_triage":
            status = "failed" if short == "correct-rate-and-reconcile-history-with-new-usage" and known_rate_refresh_defect(actual) else "inconclusive"
        elif raw in {"failed", "blocked", "inconclusive"}:
            status = raw
        else:
            status = "invalid"
    if row and row.get("error"): actual["diagnostic"]=row["error"]
    cases.append({"id":case_id,"status":status,"steps":[{"id":"usage-readback","action":"Run the isolated simulated-provider usage reconciliation.","expected":(row or {}).get("expected","Usage readback matches the documented accounting criterion."),"actual":actual or {"outcome_status":raw},"status":status,"evidence":"observations.json; provider-journal.jsonl; http.jsonl"}]})
destination.write_text(json.dumps({"schema_version":1,"release":tag,"cases":cases},indent=2)+"\n")
PYRESULTS
exit "$result"
