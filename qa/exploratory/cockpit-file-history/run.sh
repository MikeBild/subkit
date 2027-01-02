#!/usr/bin/env bash
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher-stage.sh"
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
case "${2:-history}" in
  history) journey=cockpit-file-history/journey.mjs ;;
  knowledge-reactivation) journey=knowledge-reactivation/journey.mjs ;;
  knowledge-version-review) journey=knowledge-version-review/journey.mjs ;;
  execution-pagination) journey=execution-pagination/journey.mjs ;;
  retention) journey=cockpit-file-history/retention.mjs ;;
  chat-history) journey=conversation-workspace/history.mjs ;;
  operator-remediation) journey=operator-remediation/journey.mjs ;;
  solution-lifecycle) journey=solution-lifecycle/journey.mjs ;;
  business-data-batch)
    journey=../business-data/journeys.mjs
    export QA_BUSINESS_BATCH=1 QA_RELEASE_TAG=$QA_PIN_TAG
    ;;
  report-consumption) journey=published-run-results/consumption.mjs ;;
  shopify) journey=recipes-shopify/journey.mjs ;;
  async-report-retry) journey=async-report-retry/journey.mjs ;;
  mcp-bookkeeping) journey=mcp-bookkeeping/journey.mjs ;;
  square) journey=recipes-square/journey.mjs ;;
  sendgrid) journey=recipes-sendgrid/journey.mjs ;;
  browserless) journey=recipes-browserless/journey.mjs ;;
  price-watch) journey=price-watch/journey.mjs ;;
  weekly-run-digest) journey=weekly-run-digest/journey.mjs ;;
  dynamodb) journey=recipes-dynamodb/journey.mjs ;;
  mailchimp) journey=recipes-mailchimp/journey.mjs ;;
  postgres) journey=recipes-postgres/journey.mjs ;;
  monday) journey=recipes-monday/journey.mjs ;;
  *) printf 'Unknown file-history journey: %s\n' "$2" >&2; exit 2 ;;
esac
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
project="subkit-cockpit-file-history-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
# Keep the managed host proxy for release downloads and out of the Compose fixtures.
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
merchant_container=
dynamodb_pid=
cleanup() {
  local status=$?
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  if [ -n "$dynamodb_pid" ]; then kill "$dynamodb_pid" 2>/dev/null || true; wait "$dynamodb_pid" 2>/dev/null || true; fi
  if [ -n "$merchant_container" ]; then
    docker rm -fv "$merchant_container" >/dev/null || status=1
    docker ps -aq --filter "name=^/${merchant_container}$" >"$output/merchant-cleanup-residual.txt"
    if [ -s "$output/merchant-cleanup-residual.txt" ]; then status=1; fi
  fi
  if [[ -f "$runtime/engine.private.log" ]]; then
    python3 "$root/qa/evidence.py" events < "$runtime/engine.private.log" > "$output/engine.jsonl" || true
    python3 "$root/qa/cloud/audit-engine-evidence.py" < "$runtime/engine.private.log" > "$output/engine-http.jsonl" || status=1
  fi
  if [[ -f "$runtime/ports.yml" ]]; then
    source "$root/qa/provider-suites/compose-teardown.sh"
    qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
    if [[ -s "$output/merchant-cleanup-residual.txt" ]]; then
      jq '.cleanup_verified=false' "$output/teardown.json" > "$runtime/teardown-invalid.json"
      mv "$runtime/teardown-invalid.json" "$output/teardown.json"
    fi
  fi
  df -Pk "$output" | awk 'NR==2 {print $4}' >"$output/free-kib-after.txt"
  date -u +%FT%TZ >"$output/end.txt"
  rm -rf "$runtime"
  printf '%s\n' "$status" >"$output/exit-code.txt"
  exit "$status"
}
trap cleanup EXIT
qa_launcher_stage "$output" release
read -r port SUBKIT_DB_PORT s3_port dynamodb_port < <(python3 - <<'PY'
import socket
with socket.socket() as a, socket.socket() as b, socket.socket() as c, socket.socket() as d:
    for item in (a, b, c, d):
        item.bind(("127.0.0.1", 0))
    print(*(item.getsockname()[1] for item in (a, b, c, d)))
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
case "${2:-history}" in
  square|shopify|postgres|monday|dynamodb|browserless|sendgrid)
    commit=$(jq -er '.product_commit | select(test("^[0-9a-f]{40}$"))' <<<"$QA_RELEASE")
    catalog="$runtime/templates.json"
    curl -fsSL --retry 2 "https://raw.githubusercontent.com/MikeBild/subkit/$commit/apps/engine/src/connectors/templates.json" -o "$catalog"
    sha256sum "$catalog" | cut -d' ' -f1 > "$output/release-template.sha256"
    export QA_SQUARE_SOURCE="$catalog" QA_SHOPIFY_SOURCE="$catalog" QA_POSTGRES_SOURCE="$catalog" QA_MONDAY_SOURCE="$catalog" QA_DYNAMODB_SOURCE="$catalog" QA_BROWSERLESS_SOURCE="$catalog" QA_SENDGRID_SOURCE="$catalog"
    ;;
esac
binary="$runtime/engine_linux_x64"
if [ -n "${QA_HISTORY_ENGINE_BINARY:-}" ]; then
  cp -- "$QA_HISTORY_ENGINE_BINARY" "$binary"
else
  curl -fsSL --retry 3 https://github.com/MikeBild/subkit/releases/download/$tag/engine_linux_x64 -o "$binary"
fi
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
chmod 700 "$binary"
cat >"$runtime/ports.yml" <<YAML
services:
  object-store:
    ports:
      - "127.0.0.1:$s3_port:9000"
    healthcheck:
      interval: 2s
YAML
qa_launcher_stage "$output" compose-dependencies
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
qa_launcher_stage "$output" object-store-initialization
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
if [[ "$journey" == recipes-postgres/journey.mjs ]]; then
  qa_launcher_stage "$output" merchant-database
  source "$root/qa/exploratory/recipes-postgres/setup.sh"
  export QA_OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret"
  export QA_PG_ARTIFACT_ORIGIN="http://127.0.0.1:$s3_port"
fi
if [[ "$journey" == recipes-dynamodb/journey.mjs ]]; then
  qa_launcher_stage "$output" merchant-database
  merchant_container="$project-dynamodb"
  export QA_DYNAMODB_IMAGE=amazon/dynamodb-local@sha256:1856c05cc66a0e49dc1099e483ad2851477eeebe2135250ac11a1d1227db54b1
  docker create --name "$merchant_container" "$QA_DYNAMODB_IMAGE" >/dev/null
  mkdir "$runtime/dynamodb"
  docker cp "$merchant_container:/home/dynamodblocal/." "$runtime/dynamodb"
  export QA_DYNAMODB_PORT="$dynamodb_port"
  sha256sum "$runtime/dynamodb/DynamoDBLocal.jar" | cut -d' ' -f1 > "$output/dynamodb-jar.sha256"
  (cd "$runtime/dynamodb" && exec java -Xmx256m -Djava.library.path=./DynamoDBLocal_lib \
    -jar DynamoDBLocal.jar -inMemory -sharedDb -port "$dynamodb_port") >"$runtime/dynamodb.log" 2>&1 &
  dynamodb_pid=$!
fi
cd "$runtime"
qa_launcher_stage "$output" engine-readiness
env -i TZ="${QA_HISTORY_ENGINE_TZ:-Europe/Berlin}" PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
  NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
  DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
  MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=mock SUBKIT_ALLOW_MOCK=1 \
  OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
  OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
  "$binary" >engine.private.log 2>&1 &
pid=$!
export QA_BASE="http://127.0.0.1:$port"
for _ in $(seq 1 50); do
  if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
  qa_engine_running "$pid" engine.private.log
  sleep 1
done
curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
qa_launcher_stage "$output" command-line
cp evidence/{release.json,SHA256SUMS,SHA256SUMS.sig} "$output/"
export QA_HISTORY_CLI="$runtime/subkit-linux-x64"
if [ -n "${QA_HISTORY_CLI_BINARY:-}" ]; then
  cp -- "$QA_HISTORY_CLI_BINARY" "$QA_HISTORY_CLI"
else
  curl -fsSL --retry 3 https://github.com/MikeBild/subkit/releases/download/$tag/subkit-linux-x64 -o "$QA_HISTORY_CLI"
fi
cli_digest=$(jq -r '.asset_digests["subkit-linux-x64"] | sub("^sha256:";"")' evidence/release.json)
printf '%s  %s\n' "$cli_digest" "$QA_HISTORY_CLI" | sha256sum -c -
chmod 700 "$QA_HISTORY_CLI"
"$QA_HISTORY_CLI" --version > "$output/cli-version.txt"
sha256sum "$binary" | cut -d' ' -f1 >"$output/engine-sha256.txt"
export QA_HISTORY_OUTPUT="$output"
qa_launcher_stage "$output" journey
node "$root/qa/exploratory/$journey"
