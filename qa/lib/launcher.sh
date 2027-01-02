#!/usr/bin/env bash
# Shared launcher helper (QA-5 AC-0), the body of qa/lib/launcher-template.sh as functions, so a
# journey is only its journey.mjs plus a thin local.sh (source it, never execute it):
#
#   source qa/release-pin.sh; source qa/lib/launcher.sh
#   reservation=${2:-$1/reservation.json}
#   qa_launcher_begin <journey dir> "$1" "$reservation"   evidence dir, runtime dir, cleanup trap
#   python3 qa/release.py resolve-tag "$QA_PIN_TAG"
#   qa_launcher_assert_release "$QA_PIN_COMMIT"              release.json and reservation match the pin
#   qa_launcher_start_engine                                 signed binary, database, Engine on loopback
#   node "$QA_JOURNEY_DIR/journey.mjs"
#   python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
#
# QA_DEPLOYMENT_MODE=server starts a multi-user engine (default local_workspace) on S3-compatible object
# storage (qa/lib/object-store.sh) and exports QA_BOOTSTRAP_KEY for POST /v1/bootstrap/complete.
# QA_ENGINE_EXTRA_CA_CERTS names a PEM file the Engine trusts in addition to the public roots (HTTPS fixtures).
# QA_ENGINE_WRAPPER (array, set after sourcing) is a command that starts the Engine, for example in its own network namespace; it passes
# SIGTERM on and keeps PORT reachable on the host's loopback.
# QA_ENGINE_BINARIES_DIR names a verified CLI bundle (SHA256SUMS, its signature, the binaries) the Engine serves under /install.
# QA_ENGINE_SLACK_API_URL points the Engine's Slack adapter at a synthetic Slack Web API (loopback).
# QA_KEEP_ENGINE_LOG=1 keeps engine.raw in the evidence folder (debugging only).
# QA_RUNTIME_PARENT (default: the parent of the checkout) holds the runtime folder with the Engine binary.
# Database: the release's Compose Postgres, or QA_EXTERNAL_DATABASE_URL (sofakit factory jobs).
source "$(dirname "${BASH_SOURCE[0]}")/database.sh"
source "$(dirname "${BASH_SOURCE[0]}")/object-store.sh"

qa_launcher_begin() {
  local dir="${1:?journey directory is required}"
  umask 077
  cd "$(git rev-parse --show-toplevel)"
  export QA_JOURNEY_DIR QA_RUNTIME QA_RESULTS="${2:?Supply a reserved evidence directory}"
  QA_JOURNEY_DIR=$(cd "$dir" && pwd)
  QA_LAUNCHER_RESERVATION="${3:?reservation is required}"
  [[ -f "$QA_LAUNCHER_RESERVATION" && ! -e "$QA_RESULTS/result.json" ]]
  QA_RUNTIME=$(mktemp -d "${QA_RUNTIME_PARENT:-$PWD/..}/journey-runtime.XXXXXX")
  mkdir -p "$QA_RESULTS" "$QA_RUNTIME/assets"
  export GITHUB_OUTPUT="$QA_RUNTIME/release-output" QA_RELEASE_CACHE="$QA_RUNTIME/assets"
  local shared=(qa/lib/launcher.sh qa/lib/verify-log.py qa/lib/oidc-issuer.mjs qa/lib/product-journey.mjs qa/lib/doc-journey.mjs
    qa/lib/local-connectors.mjs qa/lib/local-data-services.mjs
    qa/lib/chromium-ready.mjs qa/lib/stdio-journey.mjs qa/lib/stdio-cockpit.mjs qa/lib/fixtures/env-dump-mcp.mjs qa/lib/workspace-egress.mjs
    qa/release.py qa/release-public-key.pem qa/release-pin.sh qa/lib/database.sh qa/lib/reset-database.mjs
    qa/lib/object-store.sh qa/lib/compose-object-store-secret.sh qa/lib/reset-bucket.mjs
    qa/provider-suites/compose-teardown.sh)
  git diff --exit-code HEAD -- "$QA_JOURNEY_DIR" "${shared[@]}"
  git rev-parse HEAD > "$QA_RESULTS/qa-commit.txt"
  sha256sum "$QA_JOURNEY_DIR"/{local.sh,journey.mjs} "${shared[@]}" > "$QA_RESULTS/harness.sha256"
  export SUBKIT_BOOTSTRAP_KEY SUBKIT_DB_PASSWORD MASTER_KEY
  SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
  SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
  MASTER_KEY=$(openssl rand -hex 32)
  export SUBKIT_HOST_PORT=0 SUBKIT_DB_PORT=0 BIND_ADDRESS=127.0.0.1
  QA_LAUNCHER_PROJECT="qa-$(basename "$QA_JOURNEY_DIR" | cut -c1-40)-$(openssl rand -hex 6)"
  QA_LAUNCHER_COMPOSE=(docker compose -p "$QA_LAUNCHER_PROJECT" -f "$QA_RUNTIME/evidence/docker-compose.yml")
  QA_ENGINE_PID=
  QA_FIXTURE_PID=
  date -u +%s > "$QA_RUNTIME/started"
  trap qa_launcher_cleanup EXIT
}

qa_launcher_cleanup() {
  local remaining=0 child cleanup_status=0
  for child in "$QA_ENGINE_PID" "${QA_FIXTURE_PID:-}"; do
    if [[ -n "$child" ]]; then
      kill "$child" 2>/dev/null || true
      wait "$child" 2>/dev/null || true
      if kill -0 "$child" 2>/dev/null; then remaining=$((remaining + 1)); fi
    fi
  done
  printf '{"remaining_processes":%d}\n' "$remaining" > "$QA_RESULTS/process-teardown.json"
  printf '{"runtime_seconds":%d}\n' "$(( $(date -u +%s) - $(cat "$QA_RUNTIME/started") ))" > "$QA_RESULTS/runtime-seconds.json"
  [[ $remaining == 0 ]] || cleanup_status=1
  qa_object_store_down "$QA_RESULTS/object-store-teardown.json" || cleanup_status=1
  if [[ -n "${QA_DATABASE_MODE:-}" ]]; then
    qa_database_down "$QA_LAUNCHER_PROJECT" "$QA_RESULTS/teardown.json" "${QA_LAUNCHER_COMPOSE[@]}" || cleanup_status=1
    [[ $QA_PROVIDER_CLEANUP_VERIFIED == true && $QA_PROVIDER_REMAINING_RESOURCES == 0 ]] || cleanup_status=1
  else
    printf '%s\n' '{"database_started":false}' > "$QA_RESULTS/teardown.json"
  fi
  [[ -z "${QA_KEEP_ENGINE_LOG:-}" ]] || cp "$QA_RUNTIME/engine.raw" "$QA_RESULTS/engine.raw" 2>/dev/null || true
  rm -r -- "$QA_RUNTIME" || cleanup_status=1
  test ! -e "$QA_RUNTIME" || cleanup_status=1
  return "$cleanup_status"
}

qa_launcher_assert_release() {
  local commit="${1:?pinned commit is required}"
  cp "$QA_RUNTIME/evidence/release.json" "$QA_RESULTS/release.json"
  [[ $(jq -er .product_commit "$QA_RESULTS/release.json") == "$commit" ]]
  if [[ ${2:-} == --legacy-bulk-reservation ]] && jq -e 'type == "object" and (has("release") | not)' "$QA_LAUNCHER_RESERVATION" >/dev/null; then
    [[ $(jq -er .producer "$QA_LAUNCHER_RESERVATION") == "Bulk retest" ]]
  else
    [[ $(jq -er .release.commit "$QA_LAUNCHER_RESERVATION") == "$commit" ]]
  fi
}

# For launchers whose journeys drive the Cockpit: without a usable Chromium it hands the cause to the
# launcher's own blocked(), which writes the verdicts and exits 77.
qa_launcher_require_chromium() {
  local cause status=0
  cause=$(node qa/lib/chromium-ready.mjs) || status=$?
  [[ $status == 0 ]] || blocked "Chromium is unavailable: ${cause:-the readiness check ended with exit code $status.}"
}

qa_launcher_prepare_cli() {
  export QA_RELEASE QA_CLI
  QA_RELEASE=$(jq -c . "$QA_RESULTS/release.json")
  python3 qa/release.py download subkit-linux-x64
  QA_CLI="$QA_RUNTIME/subkit-linux-x64"
  chmod 700 "$QA_CLI"
  "$QA_CLI" --version > "$QA_RESULTS/cli-version.txt"
  [[ $(cat "$QA_RESULTS/cli-version.txt") == "$QA_PIN_VERSION" ]]
  sha256sum "$QA_CLI" | cut -d ' ' -f1 > "$QA_RESULTS/cli-binary.sha256"
}

qa_launcher_wait_ready() {
  local base="${1:?Engine base URL is required}" pid="${2:?Engine or log follower PID is required}"
  for _ in {1..60}; do
    if curl -fsS "$base/ready" >/dev/null 2>&1; then break; fi
    kill -0 "$pid" || return 1
    sleep 1
  done
  curl -fsS "$base/ready" >/dev/null
}

qa_launcher_start_engine() {
  export SUBKIT_IMAGE="$QA_PIN_ENGINE_IMAGE"
  local port expected binary="$QA_RUNTIME/engine_linux_x64"
  if [[ ${1:-} == --signed-memfd ]]; then
    local assets=${QA_SIGNED_ASSETS:?Supply the signed release assets}
    binary=${QA_ENGINE_MEMFD:?Supply the staged Engine executable}
    mkdir -p "$QA_RUNTIME/evidence"
    openssl pkeyutl -verify -pubin -inkey "${QA_RELEASE_PUBLIC_KEY:-qa/release-public-key.pem}" -rawin \
      -in "$assets/SHA256SUMS" -sigfile "$assets/SHA256SUMS.sig" > "$QA_RESULTS/signature.txt"
    (cd "$assets" && sha256sum --ignore-missing -c SHA256SUMS) > "$QA_RESULTS/asset-verification.txt"
    grep -Fx 'docker-compose.yml: OK' "$QA_RESULTS/asset-verification.txt"
    cp "$assets/docker-compose.yml" "$QA_RUNTIME/evidence/"
    expected=$(awk '$2=="engine_linux_x64" {print $1}' "$assets/SHA256SUMS")
    jq '.release' "$QA_LAUNCHER_RESERVATION" > "$QA_RESULTS/release.json"
    [[ -x "$binary" ]]
  else
    expected=$(jq -er '.asset_digests.engine_linux_x64 | sub("^sha256:"; "")' "$QA_RESULTS/release.json")
    local cached="${QA_RELEASE_CACHE:-}/engine_linux_x64"
    if [[ ${1:-} == --resolved-cache ]]; then
      SUBKIT_IMAGE=$(jq -er .engine_image "$QA_RESULTS/release.json")
      if [[ -f "$cached" ]]; then
        printf '%s  %s\n' "$expected" "$cached" | sha256sum -c -
      fi
      local metadata
      metadata=$(jq -c . "$QA_RESULTS/release.json")
      QA_RELEASE="$metadata" python3 qa/release.py download engine_linux_x64
    elif [[ -n ${QA_RELEASE_CACHE:-} && -f "$cached" ]] && printf '%s  %s\n' "$expected" "$cached" | sha256sum -c - >/dev/null; then
      cp "$cached" "$binary"
    else
      curl -fsSL --http1.1 --retry 3 --retry-all-errors "https://github.com/MikeBild/subkit/releases/download/$QA_PIN_TAG/engine_linux_x64" -o "$binary"
    fi
  fi
  printf '%s  %s\n' "$expected" "$binary" | sha256sum -c -
  if [[ ${1:-} != --signed-memfd ]]; then chmod 700 "$binary"; fi
  printf '%s\n' "$expected" > "$QA_RESULTS/engine-binary.sha256"
  qa_database_up "$QA_LAUNCHER_PROJECT" "$QA_RESULTS" "${QA_LAUNCHER_COMPOSE[@]}"
  local mode="${QA_DEPLOYMENT_MODE:-local_workspace}" storage=filesystem
  # In small factory jobs the signed Engine can fall back to text search without loading WASM embeddings.
  # A journey must opt in explicitly; never inherit an ambient SUBKIT_ALLOW_MOCK.
  local -a mock=()
  if [[ ${1:-} == --allow-mock ]]; then
    mock=(SUBKIT_ALLOW_MOCK=1)
  fi
  # The legacy multi-user MCP journeys select their provider explicitly.
  if [[ ${2:-} == --mock-provider ]]; then
    [[ $mode == server ]]
    mock+=(LLM_PROVIDER=mock SUBKIT_ALLOW_MOCK=1)
  fi
  declare -p QA_ENGINE_WRAPPER >/dev/null 2>&1 || local -a QA_ENGINE_WRAPPER=()
  local -a wasm=()
  if [[ ${QA_ENGINE_DISABLE_WASM_SIMD:-0} == 1 ]]; then
    wasm=(BUN_JSC_useWasmSIMD=0)
  fi
  local -a objects=(OBJECT_STORAGE_BACKEND=filesystem OBJECT_STORAGE_ROOT="$QA_RUNTIME/objects")
  [[ $mode == local_workspace || $mode == server ]]
  if [[ $mode == server ]]; then
    export QA_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY"
    qa_object_store_up "$QA_RESULTS"
    objects=("${QA_OBJECT_STORAGE_ENV[@]}")
    storage=$([[ $QA_OBJECT_STORAGE_MODE == external ]] && echo "external S3-compatible bucket, emptied before and after" || echo "isolated release Compose MinIO")
  fi
  jq -n --argjson wasm_simd_disabled "${#wasm[@]}" --arg db "$QA_DATABASE_MODE" --arg mode "$mode" --arg storage "$storage" '{wasm_simd_disabled:($wasm_simd_disabled == 1),engine:"signed standalone Linux binary",storage:$storage,deployment:$mode,database:(if $db == "external" then "external session-pooled Postgres, emptied before and after" else "isolated release Compose Postgres" end)}' > "$QA_RESULTS/runtime.json"
  port=$(python3 -c "import socket; s=socket.socket(); s.bind(('127.0.0.1', 0)); print(s.getsockname()[1])")
  mkdir -p "$QA_RUNTIME"/{home,state,config}
  export QA_BASE="http://127.0.0.1:$port" QA_LOCAL_LAUNCH="$QA_RUNTIME/launch-secret"
  openssl rand -hex 32 > "$QA_LOCAL_LAUNCH"
  mkfifo -m 600 "$QA_RUNTIME/launcher.stdin"
  exec 9<>"$QA_RUNTIME/launcher.stdin"
  (
    cd "$QA_RUNTIME"
    exec env -i PATH="$PATH" HOME="$QA_RUNTIME/home" CONFIGURATION_DIRECTORY="$QA_RUNTIME/config" STATE_DIRECTORY="$QA_RUNTIME/state" \
      NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" SUBKIT_DEPLOYMENT_MODE="$mode" SUBKIT_LOCAL_PORT="$port" \
      ${BUN_JSC_forceRAMSize:+BUN_JSC_forceRAMSize="$BUN_JSC_forceRAMSize"} \
      ${QA_ENGINE_EXTRA_CA_CERTS:+NODE_EXTRA_CA_CERTS="$QA_ENGINE_EXTRA_CA_CERTS"} \
      ${QA_ENGINE_BINARIES_DIR:+SUBKIT_BINARIES_DIR="$QA_ENGINE_BINARIES_DIR"} \
      ${QA_ENGINE_SLACK_API_URL:+SLACK_API_URL="$QA_ENGINE_SLACK_API_URL"} \
      DATABASE_URL="$QA_DATABASE_URL" MASTER_KEY="$MASTER_KEY" \
      SUBKIT_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY" "${objects[@]}" "${wasm[@]}" "${mock[@]}" \
      "${QA_ENGINE_WRAPPER[@]}" "$binary"
  ) <"$QA_RUNTIME/launcher.stdin" 9>&- > "$QA_RUNTIME/engine.raw" 2>&1 &
  QA_ENGINE_PID=$!
  printf '{"launch_secret":"%s"}\n' "$(cat "$QA_LOCAL_LAUNCH")" >&9
  qa_launcher_wait_ready "$QA_BASE" "$QA_ENGINE_PID"
}

# Engine in Docker the way the release ships it (QA-9 J10): the release's own Compose stack (Postgres,
# object store, engine with `extra_hosts: host.docker.internal:host-gateway`), image pinned to
# QA_PIN_ENGINE_IMAGE, published on 127.0.0.1 only. Needs Docker (hosted Linux runner); it never uses
# QA_EXTERNAL_DATABASE_URL. Sets QA_BASE and QA_DOCKER_HOST_GATEWAY, the host's address on the default
# Docker bridge (where host-gateway points). Teardown: qa_launcher_cleanup removes the Compose project.
qa_launcher_start_docker_engine() {
  export SUBKIT_IMAGE="$QA_PIN_ENGINE_IMAGE" QA_DOCKER_HOST_GATEWAY QA_BASE
  QA_DATABASE_MODE=compose
  local -a mock=(env -u SUBKIT_ALLOW_MOCK)
  if [[ ${1:-} == --allow-mock ]]; then
    mock=(env SUBKIT_ALLOW_MOCK=1)
  fi
  jq -n --arg image "$SUBKIT_IMAGE" '{engine:"pinned Engine image in the release Compose stack",image:$image,storage:"release Compose object store",deployment:"server (Docker)",database:"isolated release Compose Postgres"}' > "$QA_RESULTS/runtime.json"
  if ! "${mock[@]}" "${QA_LAUNCHER_COMPOSE[@]}" up -d --wait --wait-timeout 240 engine; then
    qa_launcher_record_engine_stop
    return 1
  fi
  QA_BASE="http://$("${QA_LAUNCHER_COMPOSE[@]}" port engine 3000)"
  QA_DOCKER_HOST_GATEWAY=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')
  [[ $QA_BASE == http://127.0.0.1:* && $QA_DOCKER_HOST_GATEWAY =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]
  curl -fsS "$QA_BASE/ready" >/dev/null
}

# A Docker engine that never became ready: keep its own boot error, without the run's secrets, as the
# reason the runner reports (runner.json `error`).
qa_launcher_record_engine_stop() {
  local reason secret
  reason=$("${QA_LAUNCHER_COMPOSE[@]}" logs --no-color --no-log-prefix engine 2>&1 | jq -Rrn '
    [inputs | fromjson? | objects] as $rows
    | (($rows | map(select(.action == "boot.failed")) | last) // ($rows | map(select(.level == "fatal" or .level == "error")) | last))
    | if . == null then "no boot error in its log"
      else [.action, .phase, .error, .cause, .next] | map(select(. != null) | if type == "string" then . else tojson end) | join(" | ") end') ||
    reason="its log was not readable"
  for secret in "${SUBKIT_BOOTSTRAP_KEY:-}" "${SUBKIT_DB_PASSWORD:-}" "${MASTER_KEY:-}"; do
    [[ -z "$secret" ]] || reason=${reason//"$secret"/[redacted]}
  done
  jq -n --arg error "engine start: the Engine container did not become ready: $reason" \
    '{stage:"engine start",exit_code:1,error:$error}' > "$QA_RESULTS/runner.json"
}

# The Docker engine's own output as engine.raw for qa/lib/verify-log.py (call before the check).
qa_launcher_docker_engine_log() {
  "${QA_LAUNCHER_COMPOSE[@]}" logs --no-color --no-log-prefix engine > "$QA_RUNTIME/engine.raw" 2>&1
}
