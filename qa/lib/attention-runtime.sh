#!/usr/bin/env bash
# Runtime shared by the four QA-12 launchers. Each run owns its Engine, identity
# provider, vendor, database and logs. The Linux image uses host networking so
# that the Engine and Chromium see the same loopback issuer and vendor.
source qa/lib/launcher.sh

attention_start_image() {
  local -a store_args=()
  local binding
  for binding in "${store_env[@]}"; do store_args+=(--env "$binding"); done
  DATABASE_URL="$QA_DATABASE_URL" MASTER_KEY="$MASTER_KEY" SUBKIT_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY" \
    docker run --detach --network=host --health-cmd "curl -fsS http://127.0.0.1:$1/ready" --env DATABASE_URL --env MASTER_KEY --env SUBKIT_BOOTSTRAP_KEY \
    --env ENGINE_LISTEN_HOST=127.0.0.1 --env "PORT=$1" --env SUBKIT_DEPLOYMENT_MODE=server --env SUBKIT_ALLOW_MOCK=1 \
    "${store_args[@]}" \
    "$QA_PIN_ENGINE_IMAGE"
}

# Bootstrap asks for the mock provider, so the standalone binary carries the same
# opt-in as the image launch (#1707). Run it in the background only
# (`attention_start_binary … &`): the background shell execs into the engine, so
# `$!` is the engine itself and attention_cleanup stops the process that serves.
attention_start_binary() {
  if [[ $BASHPID == "$$" ]]; then
    echo "attention_start_binary must run in the background so \$! is the engine" >&2
    return 1
  fi
  mkdir -p "$QA_RUNTIME"/{home,config,state}
  cd "$QA_RUNTIME"
  exec env -i PATH="$PATH" HOME="$QA_RUNTIME/home" CONFIGURATION_DIRECTORY="$QA_RUNTIME/config" STATE_DIRECTORY="$QA_RUNTIME/state" \
    NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$1" SUBKIT_DEPLOYMENT_MODE=server SUBKIT_ALLOW_MOCK=1 \
    DATABASE_URL="$QA_DATABASE_URL" MASTER_KEY="$MASTER_KEY" SUBKIT_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY" \
    "${store_env[@]}" "$2"
}

attention_cleanup() {
  local remaining=0
  if [[ -n "$engine_container" ]]; then
    docker rm -f "$engine_container" >/dev/null || remaining=$((remaining + 1))
  fi
  for child in "$engine_pid" "$vendor_pid" "$store_pid"; do
    if [[ -n "$child" ]]; then
      kill "$child" 2>/dev/null || true
      wait "$child" 2>/dev/null || true
      if kill -0 "$child" 2>/dev/null; then remaining=$((remaining + 1)); fi
    fi
  done
  printf '{"remaining_processes":%d}\n' "$remaining" > "$QA_RESULTS/process-teardown.json"
  if [[ -n "${QA_DATABASE_MODE:-}" ]]; then
    qa_database_down "$project" "$QA_RESULTS/teardown.json" "${compose[@]}"
    [[ $QA_PROVIDER_CLEANUP_VERIFIED == true && $QA_PROVIDER_REMAINING_RESOURCES == 0 ]]
  fi
  rm -r -- "$QA_RUNTIME"
  [[ $remaining == 0 ]]
}

attention_prepare() {
  export QA_RUNTIME GITHUB_OUTPUT QA_RELEASE_CACHE
  QA_RUNTIME=$(mktemp -d "${TMPDIR:-/tmp}/attention-runtime.XXXXXX")
  GITHUB_OUTPUT="$QA_RUNTIME/release-output"
  QA_RELEASE_CACHE="$QA_RUNTIME/assets"
  project="qa-attention-$(openssl rand -hex 8)"
  compose=(docker compose -p "$project" -f "$QA_RUNTIME/evidence/docker-compose.yml")
  engine_pid= engine_container= vendor_pid= store_pid=
  trap attention_cleanup EXIT
  local sources=("$journey_dir"/*.mjs "$journey_dir/local.sh" "$journey_dir/verify-log.py"
    qa/lib/{attention-journey.mjs,attention-runtime.sh,attention_log.py,retiring-vendor.mjs,assertion_proof.py,launcher.sh,database.sh,object-store.sh,compose-object-store-secret.sh,reset-database.mjs}
    qa/lib/oidc-issuer.mjs qa/desktop/oidc-server-fixture/oidc-provider.mjs qa/portal-token-scope/s3-fixture.py qa/exploratory/mcp-member-task/client.mjs
    qa/release.py qa/release-public-key.pem qa/release-pin.sh qa/provider-suites/compose-teardown.sh)
  git diff --exit-code HEAD -- "${sources[@]}"
  git rev-parse HEAD > "$QA_RESULTS/qa-commit.txt"
  sha256sum "${sources[@]}" > "$QA_RESULTS/harness.sha256"
}

attention_start() {
  export SUBKIT_BOOTSTRAP_KEY SUBKIT_DB_PASSWORD MASTER_KEY
  SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
  SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
  MASTER_KEY=$(openssl rand -hex 32)
  export SUBKIT_HOST_PORT=0 SUBKIT_DB_PORT=0 BIND_ADDRESS=127.0.0.1
  qa_database_up "$project" "$QA_RESULTS" "${compose[@]}"

  local port vendor_port store_port
  read -r port vendor_port store_port < <(python3 - <<'PORTS'
import socket
sockets = [socket.socket() for _ in range(3)]
for sock in sockets:
    sock.bind(('127.0.0.1', 0))
print(*(sock.getsockname()[1] for sock in sockets))
PORTS
)
  export QA_BASE="http://127.0.0.1:$port" QA_VENDOR="http://127.0.0.1:$vendor_port"
  export QA_VENDOR_LOG="$QA_RESULTS/vendor-requests.jsonl" QA_ENGINE_LOG="$QA_RUNTIME/engine.raw"
  : > "$QA_VENDOR_LOG"
  node "$journey_dir/vendor.mjs" "$vendor_port" "$QA_VENDOR_LOG" > "$QA_RUNTIME/vendor.out" 2>&1 &
  vendor_pid=$!
  # Server mode requires an S3-compatible bucket. Its contents live only in this fixture process.
  QA_S3_PORT="$store_port" QA_S3_LOG="$QA_RUNTIME/object-store.jsonl" \
    python3 qa/portal-token-scope/s3-fixture.py > "$QA_RUNTIME/object-store.out" 2>&1 &
  store_pid=$!
  local -a store_env=(OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$store_port" OBJECT_STORAGE_REGION=us-east-1
    OBJECT_STORAGE_BUCKET=subkit OBJECT_STORAGE_ACCESS_KEY_ID=fixture OBJECT_STORAGE_SECRET_ACCESS_KEY=fixture-only
    OBJECT_STORAGE_PATH_STYLE=true)
  local engine
  if [[ $QA_DATABASE_MODE == compose ]]; then
    [[ $(jq -er .engine_image "$QA_RESULTS/release.json") == "$QA_PIN_ENGINE_IMAGE" ]]
    engine_container=$(attention_start_image "$port")
    docker logs -f "$engine_container" > "$QA_ENGINE_LOG" 2>&1 &
    engine_pid=$!
    engine="$QA_PIN_ENGINE_IMAGE"
  else
    local binary="$QA_RUNTIME/engine_linux_x64" digest
    digest=$(jq -er '.asset_digests.engine_linux_x64 | sub("^sha256:"; "")' "$QA_RESULTS/release.json")
    curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/$QA_PIN_TAG/engine_linux_x64" -o "$binary"
    printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
    chmod 700 "$binary"
    printf '%s\n' "$digest" > "$QA_RESULTS/engine-binary.sha256"
    attention_start_binary "$port" "$binary" > "$QA_ENGINE_LOG" 2>&1 &
    engine_pid=$!
    engine="signed standalone Linux binary"
  fi
  jq -n --arg db "$QA_DATABASE_MODE" --arg engine "$engine" \
    '{engine:$engine, database:$db, storage:"loopback S3 fixture", deployment:"server", sign_in:"local OIDC"}' > "$QA_RESULTS/runtime.json"
  qa_launcher_wait_ready "$QA_BASE" "$engine_pid"
  grep -q 'vendor ready' "$QA_RUNTIME/vendor.out"
}
