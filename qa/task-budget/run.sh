#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher-stage.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
cd "$root"
bash -n qa/task-budget/run.sh
case "${2:-round-budget}" in
  round-budget) journey=qa/task-budget/journey.mjs ;;
  execution-identity) journey=qa/execution-identity/journey.mjs ;;
  delegate-invitation) journey=qa/notification-delegate/invitation.mjs ;;
  delegate-role) journey=qa/notification-delegate/journey.mjs ;;
  approval-expiry) journey=qa/approval-expiry/journey.mjs ;;
  pair-decisions) journey=qa/pair-decisions/journey.mjs ;;
  task-ownership) journey=qa/task-ownership/journey.mjs ;;
  task-criterion) journey=qa/task-criterion/journey.mjs ;;
  workflow-approval-narrowing) journey=qa/workflow-approval-narrowing/journey.mjs ;;
  clipper-managed) journey=qa/clipper-managed/journey.mjs ;;
  knowledge-intake) journey=qa/knowledge-intake/journey.mjs ;;
  knowledge-search) journey=qa/knowledge-search/journey.mjs ;;
  intake-tranche) journey=qa/intake-decision-tranche/journey.mjs ;;
  intake-cli-recovery) journey=qa/exploratory/intake-cli-recovery/journey.mjs ;;
  mcp-business) journey=qa/mcp/business-reads.mjs ;;
  mcp-results) journey=qa/mcp-results/journey.mjs ;;
  mcp-boundaries) journey=qa/mcp-boundaries/journey.mjs ;;
  mcp-signed-executable-fallback) journey=qa/mcp/signed-executable-smoke-fallback.mjs ;;
  admin-settings) journey=qa/exploratory/admin-settings/journey.mjs ;;
  mcp-timeout) journey=qa/exploratory/mcp-timeout/journey.mjs ;;
  conversation-workspace) journey=qa/exploratory/conversation-workspace/journey.mjs ;;
  conversation-branch) journey=qa/exploratory/conversation-workspace/history.mjs ;;
  workflow-history) journey=qa/exploratory/workflow-history/cases.mjs ;;
  categories) journey=qa/exploratory/categories/cases.mjs ;;
  cockpit-help) journey=qa/exploratory/cockpit-help/cases.mjs ;;
  first-time-settings) journey=qa/exploratory/first-time-settings/journey.mjs ;;
  keyboard-cockpit) journey=qa/exploratory/keyboard-cockpit/cases.mjs ;;
  cockpit-object-context) journey=qa/exploratory/cockpit-object-context/journey.mjs ;;
  catalog-discovery) journey=qa/catalog-discovery/journey.mjs ;;
  direct-skill-library) journey=qa/exploratory/direct-skill-library/journey.mjs ;;
  owner-invitation) journey=qa/owner-invitation/journey.mjs ;;
  cockpit-file-history) journey=qa/exploratory/cockpit-file-history/journey.mjs ;;
  cockpit-feedback) journey=qa/exploratory/cockpit-feedback/journey.mjs ;;
  feedback-offline) journey=qa/exploratory/feedback-offline/journey.mjs ;;
  workspace-preferences) journey=qa/exploratory/workspace-preferences/journey.mjs ;;
  solution-lifecycle) journey=qa/exploratory/solution-lifecycle/journey.mjs ;;
  usage-series) journey=qa/usage-series/journey.mjs ;;
  usage-query) journey=qa/usage-query/journey.mjs ;;
  usage-controls) journey=qa/usage-controls/journey.mjs ;;
  usage-prices) journey=qa/usage-prices/journey.mjs ;;
  usage-investigation) journey=qa/usage-investigation/journey.mjs ;;
  workflow-authoring) journey=qa/workflow-authoring/journey.mjs ;;
  source-pagination) journey=qa/exploratory/knowledge-pagination.py ;;
  runbook-reading) journey=qa/runbook-reading/journey.mjs ;;
  *) echo "Unknown journey: $2" >&2; exit 2 ;;
esac
if [[ "$journey" == *.mjs ]]; then node --check "$journey"; fi
# Name the step and the error that stopped the suite; a stop is never a verdict.
write_stop_receipt() { # <output> <stage> <exit code> <tag>
  [[ -f "$1/launcher.json" ]] || printf '{"last_stage":"%s","command_exit":%d}\n' "$2" "$3" >"$1/launcher.json"
  python3 "$root/qa/task-budget/receipt.py" "$1/observations.json" "$4" >"$1/spec-results.json" || true
  rm -f "$1/launcher-stderr.txt"
}
if [[ "$journey" != qa/usage-series/journey.mjs && "$journey" != qa/usage-query/journey.mjs && "$journey" != qa/mcp/business-reads.mjs && "$journey" != qa/mcp/signed-executable-smoke-fallback.mjs && "$journey" != qa/exploratory/categories/cases.mjs && "$journey" != qa/exploratory/intake-cli-recovery/journey.mjs ]] && ! node -e 'require.resolve(process.env.QA_PLAYWRIGHT_MODULE || "playwright", {paths: ["./qa"]})' >/dev/null 2>&1; then
  missing="task-budget requires Playwright; run npm ci --prefix qa"
  echo "$missing" >&2
  if [[ "$journey" == qa/task-budget/journey.mjs && -d "${1:-}" && -z "$(ls -A "$1")" ]]; then
    echo "$missing" >"$1/launcher-stderr.txt"
    write_stop_receipt "$1" prerequisites 77 "${QA_RELEASE_TAG:-}"
  fi
  exit 77
fi
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
runtime=$(mktemp -d)
project="subkit-task-budget-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f "$runtime/ports.yml")
pid=
provider_pid=
driver_pid=
stage=release
cleanup() {
  local rc=$?
  if [[ ${QA_FIRST_PARTY_DIAGNOSTICS:-} == 1 ]]; then
    printf '{"last_stage":"%s","command_exit":%d}\n' "$stage" "$rc" >"$output/launcher.json"
    if [[ -f "$runtime/engine.private.log" && ! -f "$output/engine.jsonl" ]]; then
      python3 "$root/qa/evidence.py" events <"$runtime/engine.private.log" >"$output/engine.jsonl" || true
    fi
  fi
  if [ -n "$driver_pid" ]; then kill "$driver_pid" 2>/dev/null || true; wait "$driver_pid" 2>/dev/null || true; fi
  if [ -n "$provider_pid" ]; then kill "$provider_pid" 2>/dev/null || true; wait "$provider_pid" 2>/dev/null || true; fi
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  if [[ "$journey" == qa/task-budget/journey.mjs && ! -s "$output/spec-results.json" ]]; then
    qa_release_stderr
    cp "$runtime/launcher-stderr.txt" "$output/" || true
    write_stop_receipt "$output" "$stage" "$rc" "${tag:-${QA_RELEASE_TAG:-}}"
  fi
  source "$root/qa/provider-suites/compose-teardown.sh"
  qa_provider_compose_teardown "$project" "$output/teardown.json" "${compose[@]}"
  rm -rf "$runtime"
  [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || exit 1
}
trap cleanup EXIT
if [[ "$journey" == qa/task-budget/journey.mjs ]]; then qa_capture_stderr "$runtime/launcher-stderr.txt"; fi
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
export QA_RUNTIME="$runtime"
if [[ -n ${QA_RELEASE:-} ]]; then
  GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
else
  GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve-tag "${QA_RELEASE_TAG:-$QA_PIN_TAG}"
fi
tag=$(jq -er .tag "$runtime/evidence/release.json")
if [[ -n ${QA_RELEASE_TAG:-} && "$QA_RELEASE_TAG" != "$tag" ]]; then
  echo "QA_RELEASE_TAG differs from the signed release" >&2
  exit 77
fi
: "${QA_CHROMIUM_EXECUTABLE:=/usr/bin/chromium}"
if [[ "$journey" != qa/usage-series/journey.mjs && "$journey" != qa/usage-query/journey.mjs && "$journey" != qa/mcp/business-reads.mjs && "$journey" != qa/mcp/signed-executable-smoke-fallback.mjs && "$journey" != qa/exploratory/intake-cli-recovery/journey.mjs ]] && [ ! -x "$QA_CHROMIUM_EXECUTABLE" ]; then
  echo "task-budget requires an executable Chromium at QA_CHROMIUM_EXECUTABLE" >&2
  exit 77
fi
export QA_RUNTIME="$runtime" QA_RELEASE_TAG="$tag" QA_CHROMIUM_EXECUTABLE
binary="$runtime/engine_linux_x64"
curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$tag/engine_linux_x64" -o "$binary"
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
python3 - "$runtime/evidence/release.json" "$output/release-verification.json" "$digest" <<'PYVERIFY'
import json
import sys
from pathlib import Path
release = json.loads(Path(sys.argv[1]).read_text())
Path(sys.argv[2]).write_text(json.dumps({
    "release_id": release["release_id"],
    "tag": release["tag"],
    "product_commit": release["product_commit"],
    "release_manifest_signatures_verified": True,
    "engine_sha256_verified_against_signed_manifest": sys.argv[3],
}, indent=2) + "\n")
PYVERIFY
chmod 700 "$binary"
export QA_SIGNED_ENGINE_SHA="$digest"
cat >"$runtime/ports.yml" <<YAML
services:
  object-store-init:
    environment: &local
      HTTP_PROXY: ""
      HTTPS_PROXY: ""
      ALL_PROXY: ""
      http_proxy: ""
      https_proxy: ""
      all_proxy: ""
      NO_PROXY: localhost,127.0.0.1,object-store
      no_proxy: localhost,127.0.0.1,object-store
  object-store:
    environment: *local
    ports:
      - "127.0.0.1:$s3_port:9000"
YAML
stage=compose-dependencies
"${compose[@]}" up -d --wait --wait-timeout 180 postgres object-store
stage=object-store-initialization
"${compose[@]}" run --rm --no-deps object-store-init
s3_secret=$(qa_compose_object_store_secret "${compose[@]}")
if [[ "$journey" == qa/usage-series/journey.mjs || "$journey" == qa/usage-query/journey.mjs || ( "$journey" == qa/clipper-managed/journey.mjs && "${QA_CLIPPER_PROBE_ONLY:-0}" != 1 ) ||
      "$journey" == qa/intake-decision-tranche/journey.mjs ||
      "$journey" == qa/knowledge-intake/journey.mjs ||
      "$journey" == qa/knowledge-search/journey.mjs ||
      "$journey" == qa/mcp/business-reads.mjs || "$journey" == qa/exploratory/workflow-history/cases.mjs ||
      "$journey" == qa/exploratory/categories/cases.mjs || "$journey" == qa/exploratory/direct-skill-library/journey.mjs || "$journey" == qa/owner-invitation/journey.mjs ||
      "$journey" == qa/exploratory/cockpit-file-history/journey.mjs || "$journey" == qa/exploratory/solution-lifecycle/journey.mjs ||
      "$journey" == qa/exploratory/intake-cli-recovery/journey.mjs ||
      "$journey" == qa/notification-delegate/invitation.mjs ||
      ( "$journey" == qa/task-criterion/journey.mjs && ( "${QA_TASK_CRITERION_CASE:-}" == cli-unicode || "${QA_TASK_CRITERION_CASE:-}" == budget-label ) ) ]]; then
  QA_RELEASE="$(cat "$runtime/evidence/release.json")" python3 qa/release.py download subkit-linux-x64
  chmod 700 "$runtime/subkit-linux-x64"
  export QA_TASK_CLI="$runtime/subkit-linux-x64"
fi
cd "$runtime"
stage=local-provider
llm_provider=openai
if [[ "$journey" == qa/knowledge-intake/journey.mjs || "$journey" == qa/knowledge-search/journey.mjs ]]; then llm_provider=mock; fi
# These journeys explicitly request mock at bootstrap. Preserve the
# local provider selection and the default for every other journey.
provider_env=("LLM_PROVIDER=$llm_provider")
case "$journey" in
  qa/catalog-discovery/journey.mjs|qa/workflow-authoring/journey.mjs|qa/knowledge-intake/journey.mjs|qa/knowledge-search/journey.mjs|\
  qa/mcp/business-reads.mjs|qa/mcp/signed-executable-smoke-fallback.mjs|qa/notification-delegate/invitation.mjs|qa/owner-invitation/journey.mjs|\
  qa/usage-controls/journey.mjs|qa/usage-prices/journey.mjs|qa/usage-query/journey.mjs|qa/usage-series/journey.mjs|\
  qa/exploratory/admin-settings/journey.mjs|qa/exploratory/categories/cases.mjs|qa/exploratory/cockpit-file-history/journey.mjs|\
  qa/exploratory/cockpit-help/cases.mjs|qa/exploratory/cockpit-object-context/journey.mjs|qa/exploratory/conversation-workspace/history.mjs|\
  qa/exploratory/conversation-workspace/journey.mjs|qa/exploratory/direct-skill-library/journey.mjs|qa/exploratory/intake-cli-recovery/journey.mjs|\
  qa/exploratory/keyboard-cockpit/cases.mjs|qa/exploratory/knowledge-pagination.py|qa/exploratory/mcp-timeout/journey.mjs|\
  qa/exploratory/solution-lifecycle/journey.mjs|qa/exploratory/workflow-history/cases.mjs|qa/exploratory/workspace-preferences/journey.mjs)
    provider_env+=(SUBKIT_ALLOW_MOCK=1) ;;
esac
provider=qa/task-budget/provider.mjs
if [[ "$journey" == qa/exploratory/first-time-settings/journey.mjs ]]; then provider=qa/task-personas/provider.mjs; fi
if [[ "$journey" == qa/usage-investigation/journey.mjs ]]; then provider=qa/usage-investigation/provider.mjs; fi
export QA_COMPOSE_PROJECT="$project"
if [[ "$journey" == qa/execution-identity/journey.mjs ]]; then export QA_EXECUTION_IDENTITY_PROVIDER=1; fi
node "$root/$provider" "$runtime/provider-port" >provider.private.log 2>&1 &
provider_pid=$!
for _ in $(seq 1 30); do if [ -s provider-port ]; then break; fi; kill -0 "$provider_pid"; sleep 1; done
export QA_OPENAI_URL="http://127.0.0.1:$(cat provider-port)/v1"
printf '{"llm":{"providers":{"openai":{"base_url":"%s"}}}}\n' "$QA_OPENAI_URL" >config/subkit.config.json
stage=engine-readiness
export QA_BASE="http://127.0.0.1:$port"
start_engine() {
  env -i TZ="${QA_TASK_ENGINE_TZ:-Europe/Berlin}" PATH="$PATH" HOME="$runtime/home" CONFIGURATION_DIRECTORY="$runtime/config" STATE_DIRECTORY="$runtime/state" \
    NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
    DATABASE_URL="postgres://subkit:$SUBKIT_DB_PASSWORD@127.0.0.1:$SUBKIT_DB_PORT/subkit" \
    MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" "${provider_env[@]}" OPENAI_BASE_URL="$QA_OPENAI_URL" OPENAI_API_KEY=synthetic-offline \
    OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
    OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
    "$binary" >>engine.private.log 2>&1 &
  pid=$!
  for _ in $(seq 1 50); do
    if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
    qa_engine_running "$pid" engine.private.log
    sleep 1
  done
  curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
}
start_engine
stage=journey
result=0
if [[ -z ${QA_STOP_FILE:-} ]]; then
  export QA_STOP_FILE="$output/journey-stop.json"
  export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--import=$root/qa/cloud/journey-stop.mjs"
fi
export SUBKIT_BOOTSTRAP_KEY="$bootstrap"
case "$journey" in
  qa/knowledge-search/journey.mjs)
    if [[ "${QA_KNOWLEDGE_RESTART:-0}" != 1 ]]; then
      node "$root/$journey" || result=$?
    else
      node "$root/$journey" &
      driver_pid=$!
      for _ in $(seq 1 240); do
        if [[ -f knowledge-restart.request ]] || ! kill -0 "$driver_pid" 2>/dev/null; then break; fi
        sleep 1
      done
      if [[ -f knowledge-restart.request ]]; then
        old_pid=$pid
        kill -TERM "$old_pid"
        for _ in $(seq 1 45); do if ! kill -0 "$old_pid" 2>/dev/null; then break; fi; sleep 1; done
        if kill -0 "$old_pid" 2>/dev/null; then
          echo "Isolated Engine did not stop within 45 seconds" >&2
          kill -KILL "$old_pid"
          wait "$old_pid" || true
          exit 1
        fi
        old_exit=0
        wait "$old_pid" || old_exit=$?
        pid=
        start_engine
        jq -n --argjson old "$old_pid" --argjson new "$pid" --argjson exit "$old_exit" \
          '{previous_pid:$old,replacement_pid:$new,previous_exit:$exit}' > knowledge-restart.tmp
        mv knowledge-restart.tmp knowledge-restart.response
      fi
      wait "$driver_pid" || result=$?
      driver_pid=
    fi
    ;;
  qa/exploratory/knowledge-pagination.py)
    printf '%s\n' "$QA_BASE" > origin
    ln -s evidence/release.json release.json
    (
      cd "$root"
      node qa/smoke.mjs bootstrap cockpit
    )
    QA_KNOWLEDGE_POSTGRES="$project-postgres-1" python3 "$root/$journey" || result=$?
    rm -f key
    ;;
  qa/usage-query/journey.mjs|qa/usage-series/journey.mjs)
    QA_USAGE_CLI="$runtime/subkit-linux-x64" node "$root/$journey" || result=$?
    ;;
  qa/mcp/business-reads.mjs)
    export QA_CLI="$runtime/subkit-linux-x64"
    node "$root/$journey" seed && node "$root/$journey" run || result=$?
    ;;
  qa/mcp/signed-executable-smoke-fallback.mjs)
    node "$root/$journey" || result=$?
    ;;
  qa/exploratory/conversation-workspace/history.mjs)
    QA_HISTORY_OUTPUT="$runtime/evidence" node "$root/$journey" || result=$?
    ;;
  qa/exploratory/workflow-history/cases.mjs|qa/exploratory/categories/cases.mjs)
    ln -s "$runtime/subkit-linux-x64" "$runtime/subkit"
    export QA_RESULTS="$runtime/evidence" QA_ENGINE_BINARY_SHA="$digest"
    export QA_CLI_SHA=$(sha256sum "$runtime/subkit-linux-x64" | cut -d' ' -f1)
    node "$root/$journey" || result=$?
    ;;
  qa/exploratory/cockpit-help/cases.mjs|qa/exploratory/keyboard-cockpit/cases.mjs)
    QA_RESULTS="$runtime/evidence" QA_ENGINE_BINARY_SHA="$digest" node "$root/$journey" || result=$?
    ;;
  qa/exploratory/cockpit-object-context/journey.mjs)
    QA_FIRST_BOOTSTRAP="$bootstrap" QA_FIRST_OUTPUT="$runtime/evidence" QA_FIRST_ENGINE_SHA="$digest" node "$root/$journey" || result=$?
    ;;
  qa/owner-invitation/journey.mjs|qa/exploratory/intake-cli-recovery/journey.mjs|qa/notification-delegate/invitation.mjs)
    QA_CLI="$runtime/subkit-linux-x64" node "$root/$journey" || result=$?
    ;;
  qa/exploratory/cockpit-file-history/journey.mjs|qa/exploratory/solution-lifecycle/journey.mjs)
    QA_HISTORY_CLI="$runtime/subkit-linux-x64" QA_HISTORY_OUTPUT="$runtime/evidence" node "$root/$journey" || result=$?
    ;;
  qa/task-criterion/journey.mjs)
    if [[ ${QA_TASK_CRITERION_CASE:-} != round-restart ]]; then
      node "$root/$journey" || result=$?
    else
      node "$root/$journey" &
      driver_pid=$!
      for _ in $(seq 1 200); do
        if ! kill -0 "$driver_pid" 2>/dev/null || ! kill -0 "$pid" 2>/dev/null; then break; fi
        sleep 1
      done
      if ! kill -0 "$pid" 2>/dev/null; then
        exit_before_restart=0
        wait "$pid" || exit_before_restart=$?
        pid=
        starts=1
        if [[ "$exit_before_restart" != 0 ]]; then
          start_engine
          starts=2
        fi
        jq -n --argjson code "$exit_before_restart" --argjson starts "$starts"           '{old_exit:$code,starts:$starts}' >evidence/task-restart-supervisor.json
      fi
      wait "$driver_pid" || result=$?
      driver_pid=
    fi
    ;;
  *) node "$root/$journey" || result=$? ;;
esac
python3 "$root/qa/evidence.py" events <engine.private.log >evidence/engine.jsonl
if [[ "$journey" == qa/exploratory/intake-cli-recovery/journey.mjs ]]; then
  python3 "$root/qa/cloud/audit-engine-evidence.py" <engine.private.log >"$output/engine-http.jsonl"
fi
for artifact in evidence/release.json evidence/observations.json evidence/evidence.json evidence/provider.json evidence/engine.jsonl evidence/engine-requests.jsonl evidence/cases.json evidence/protocol.json evidence/canonical-workflow.json evidence/fixture.json evidence/journey.json evidence/result.json evidence/operation-engine.jsonl evidence/workflow-lifecycle.jsonl evidence/task-restart-supervisor.json evidence/task-restart-lifecycle.jsonl evidence/task-effect-receiver.json evidence/runtime.jsonl evidence/workspace-preferences.json evidence/usage-export.csv evidence/feedback-offline.json evidence/feedback-journey.json evidence/mcp-signed-executable-fallback.json evidence/spec-results.json evidence/*.png; do
  if [ -f "$artifact" ]; then cp "$artifact" "$output/"; fi
done
if [[ "$journey" == qa/task-budget/journey.mjs && -s "$output/observations.json" ]]; then
  python3 "$root/qa/task-budget/receipt.py" "$output/observations.json" "$tag" >"$output/spec-results.json"
fi
exit "$result"
