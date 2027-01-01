#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/compose-object-store-secret.sh"
umask 077
suite=$1
output=$2
source qa/provider-suites/compose-teardown.sh
mkdir -p "$output"
export SUBKIT_IMAGE SUBKIT_HOST_PORT SUBKIT_DB_PORT
: "${QA_RELEASE_TAG:?signed release required}"
bash qa/release.sh docker-compose.yml
if [[ ( "$suite" == local-workspace-* || "$suite" == schedule-auto-pause ) && -n "${QA_MOVE_CLI_BINARY:-}" ]]; then
  export QA_CLI="$QA_MOVE_CLI_BINARY"
  digest=$(jq -er '.asset_digests["subkit-linux-x64"] | sub("^sha256:";"")' <<<"$QA_RELEASE")
  printf '%s  %s\n' "$digest" "$QA_CLI" | sha256sum -c --status
else
  bash qa/release.sh subkit-linux-x64
  export QA_CLI="$QA_RUNTIME/subkit-linux-x64"
  chmod +x "$QA_CLI"
fi
printf '%s\n' "$QA_RELEASE" > "$output/release.json"
df -Pk "$QA_RUNTIME" | awk 'NR==2 {print $4}' > "$output/free-kib-before.txt"
projects=()
engine_processes=()
postgres_processes=()
postgres_labels=()
object_store_processes=()
compose() {
  local label=$1
  shift
  docker compose -p "$QA_PROJECT-$label" --env-file "$QA_RUNTIME/$label.env" \
    -f "$QA_RUNTIME/docker-compose.yml" -f qa/exploratory/workspace-preferences/loopback.yml -f "$QA_RUNTIME/$label.ports.yml" "$@"
}
cleanup() {
  local status=$? label pid
  for pid in "${engine_processes[@]}"; do
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  done
  for label in "${projects[@]}"; do
    if [[ -f "$QA_RUNTIME/$label.engine.log" ]]; then
      python3 qa/evidence.py events < "$QA_RUNTIME/$label.engine.log" > "$output/engine-$label.jsonl" || true
    else
      compose "$label" logs --no-color --no-log-prefix engine | python3 qa/evidence.py events > "$output/engine-$label.jsonl" || true
    fi
    qa_provider_compose_teardown "$QA_PROJECT-$label" "$output/teardown-$label.json" compose "$label"
    [[ "$QA_PROVIDER_CLEANUP_VERIFIED" == true && "$QA_PROVIDER_REMAINING_RESOURCES" == 0 ]] || status=1
  done
  for pid in "${object_store_processes[@]}" "${postgres_processes[@]}"; do
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    if kill -0 "$pid" 2>/dev/null; then status=1; fi
  done
  if (( ${#postgres_labels[@]} )); then
    local remaining=0
    for pid in "${engine_processes[@]}" "${object_store_processes[@]}" "${postgres_processes[@]}"; do
      if kill -0 "$pid" 2>/dev/null; then remaining=$((remaining + 1)); fi
    done
    for label in "${postgres_labels[@]}"; do
      if [[ -f "$QA_RUNTIME/$label.engine.log" ]]; then
        python3 qa/evidence.py events < "$QA_RUNTIME/$label.engine.log" > "$output/engine-$label.jsonl"
      fi
    done
    jq -n --argjson remaining "$remaining" --argjson clusters "${#postgres_labels[@]}" \
      '{cleanup_verified:($remaining==0), remaining_project_resources:$remaining, postgres_clusters:$clusters}' > "$output/teardown.json"
  fi
  if (( ${#projects[@]} )); then
    jq -s '{compose_down_exit:(map(.compose_down_exit)|max), cleanup_verified:all(.cleanup_verified),
      remaining_project_resources:(if all(.remaining_project_resources != null) then map(.remaining_project_resources)|add else null end)}' \
      "$output"/teardown-?.json > "$output/teardown.json"
  fi
  df -Pk "$QA_RUNTIME" | awk 'NR==2 {print $4}' > "$output/free-kib-after.txt"
  exit "$status"
}
trap cleanup EXIT
start() {
  local label=$1 port=$2 db_port=$3 s3_port=${4:-}
  export QA_BASE="http://127.0.0.1:$port"
  export SUBKIT_BOOTSTRAP_KEY
  SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
  printf 'SUBKIT_IMAGE=%s\nSUBKIT_HOST_PORT=%s\nSUBKIT_DB_PORT=%s\nBIND_ADDRESS=127.0.0.1\nSUBKIT_BOOTSTRAP_KEY=%s\nSUBKIT_DB_PASSWORD=%s\nMASTER_KEY=%s\n' \
    "$SUBKIT_IMAGE" "$port" "$db_port" "$SUBKIT_BOOTSTRAP_KEY" "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" > "$QA_RUNTIME/$label.env"
  unset SUBKIT_HOST_PORT SUBKIT_DB_PORT SUBKIT_BOOTSTRAP_KEY SUBKIT_DB_PASSWORD MASTER_KEY
  if [[ ( "$suite" != local-workspace-* && "$suite" != schedule-auto-pause ) || -z "${QA_MOVE_PG_ROOT:-}" ]]; then
    projects+=("$label")
  fi
  printf '{}\n' > "$QA_RUNTIME/$label.ports.yml"
  if [[ ( "$suite" == local-workspace-* || "$suite" == schedule-auto-pause ) ]]; then
    local mode=server input=/dev/null operator_dir="$QA_RUNTIME/$label"
    local bootstrap password master pid database=subkit
    local -a storage=(OBJECT_STORAGE_BACKEND=filesystem OBJECT_STORAGE_ROOT="$operator_dir/files")
    # Only the server bootstraps with the mock; the local workspace is set up by its launch secret.
    local -a mock=()
    bootstrap=$(sed -n 's/^SUBKIT_BOOTSTRAP_KEY=//p' "$QA_RUNTIME/$label.env")
    password=$(sed -n 's/^SUBKIT_DB_PASSWORD=//p' "$QA_RUNTIME/$label.env")
    master=$(sed -n 's/^MASTER_KEY=//p' "$QA_RUNTIME/$label.env")
    mkdir -p "$operator_dir"/{config,home,state}
    if [[ -n "${QA_MOVE_PG_ROOT:-}" ]]; then
      local pgbin="$QA_MOVE_PG_ROOT/lib/postgresql/17/bin"
      printf '%s\n' "$password" > "$operator_dir/pg-password"
      "$pgbin/initdb" -L "$QA_MOVE_PG_ROOT/share/postgresql/17" -D "$operator_dir/pgdata" \
        -U subkit -A scram-sha-256 --pwfile="$operator_dir/pg-password" --no-locale -E UTF8 \
        >"$operator_dir/initdb.log" 2>&1
      rm -f "$operator_dir/pg-password"
      "$pgbin/postgres" -D "$operator_dir/pgdata" -h 127.0.0.1 -p "$db_port" -k "$operator_dir" \
        >"$operator_dir/postgres.log" 2>&1 &
      postgres_processes+=("$!")
      postgres_labels+=("$label")
      for _ in $(seq 1 40); do
        [[ ! -S "$operator_dir/.s.PGSQL.$db_port" ]] || break
        kill -0 "${postgres_processes[-1]}"
        sleep 0.25
      done
      test -S "$operator_dir/.s.PGSQL.$db_port"
      database=postgres
    else
      compose "$label" up -d --wait --wait-timeout 120 postgres
    fi
    if [[ "$label" == a ]]; then
      mode=local_workspace
      input="$operator_dir/launcher.stdin"
      mkfifo -m 600 "$input"
      exec 9<>"$input"
    else
      mock=(SUBKIT_ALLOW_MOCK=1)
      local access=subkit s3_secret
      if [[ -n "${QA_MOVE_PG_ROOT:-}" ]]; then
        source qa/desktop/oidc-object-store/probe.sh
        source qa/desktop/oidc-object-store/rustfs.sh
        QA_OIDC_S3_PORT=$s3_port
        QA_OIDC_S3_ACCESS=$(openssl rand -hex 12)
        QA_OIDC_S3_SECRET=$(openssl rand -hex 32)
        prepare_rustfs "$operator_dir/rustfs"
        cp "$operator_dir/rustfs/provenance.json" "$output/object-store-provenance.json"
        if ! start_rustfs "$operator_dir"; then
          object_store_processes+=("$RUSTFS_PID")
          return 1
        fi
        object_store_processes+=("$RUSTFS_PID")
        s3_roundtrip "$operator_dir" "$output/object-store-roundtrip.json"
        access=$QA_OIDC_S3_ACCESS
        s3_secret=$QA_OIDC_S3_SECRET
      else
        cat > "$QA_RUNTIME/$label.ports.yml" <<YAML
services:
  object-store:
    ports:
      - "127.0.0.1:$s3_port:9000"
YAML
        compose "$label" up -d --wait --wait-timeout 120 object-store
        compose "$label" run --rm --no-deps object-store-init
        s3_secret=$(qa_compose_object_store_secret compose "$label")
      fi
      storage=(OBJECT_STORAGE_BACKEND=s3 "OBJECT_STORAGE_ENDPOINT=http://127.0.0.1:$s3_port"
        OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit OBJECT_STORAGE_PATH_STYLE=true
        "OBJECT_STORAGE_ACCESS_KEY_ID=$access" "OBJECT_STORAGE_SECRET_ACCESS_KEY=$s3_secret")
    fi
    (
      cd "$operator_dir"
      exec env -i PATH="$PATH" HOME="$operator_dir/home" CONFIGURATION_DIRECTORY="$operator_dir/config" STATE_DIRECTORY="$operator_dir/state" \
        NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" SUBKIT_DEPLOYMENT_MODE="$mode" SUBKIT_LOCAL_PORT="$port" \
        DATABASE_URL="postgres://subkit:$password@127.0.0.1:$db_port/$database" MASTER_KEY="$master" \
        SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=mock "${mock[@]}" \
        "${storage[@]}" "$binary"
    ) <"$input" 9>&- >"$QA_RUNTIME/$label.engine.log" 2>&1 &
    pid=$!
    engine_processes+=("$pid")
    if [[ "$label" == a ]]; then
      local selected_port=
      for _ in $(seq 1 240); do
        selected_port=$(jq -Rr 'fromjson? | select(.event == "subkit.local_workspace.ready") | .port' "$QA_RUNTIME/$label.engine.log" | tail -1)
        [[ -z "$selected_port" ]] || break
        kill -0 "$pid"
        sleep 0.25
      done
      [[ "$selected_port" =~ ^[0-9]{4,5}$ ]] && (( selected_port >= 1024 && selected_port <= 65535 ))
      export QA_LOCAL_SOURCE="http://127.0.0.1:$selected_port"
      QA_BASE="$QA_LOCAL_SOURCE"
      printf '{"launch_secret":"%s"}\n' "$QA_LOCAL_LAUNCH_SECRET" >&9
      printf '%s\n' '{"mode":"local_workspace","ready_line":true,"stdin_handoff_lines":1}' > "$output/source-launch.json"
    else
      export QA_TARGET_BASE="$QA_BASE" QA_TARGET_BOOTSTRAP="$bootstrap"
    fi
    for _ in $(seq 1 60); do
      curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1 && break
      kill -0 "$pid"
      sleep 1
    done
    curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
    local expected_version
    expected_version=$(python3 qa/lib/subject_version.py)
    # A health version equal to a non-empty one is not empty either.
    : "${expected_version:?the subject names no engine version}"
    curl --noproxy '*' -fsS "$QA_BASE/health" |
      jq -e --arg version "$expected_version" 'select(.version==$version)|{version}' > "$output/health-$label.json"
    return
  fi
  if [[ -n "$s3_port" ]]; then
    cat > "$QA_RUNTIME/$label.ports.yml" <<YAML
services:
  object-store:
    ports:
      - "127.0.0.1:$s3_port:9000"
YAML
    compose "$label" up -d --wait --wait-timeout 180 postgres object-store
    compose "$label" run --rm --no-deps object-store-init
    s3_secret=$(qa_compose_object_store_secret compose "$label")
    local operator_dir="$QA_RUNTIME/$label" bootstrap password master
    mkdir -p "$operator_dir"/{config,home,state}
    bootstrap=$(sed -n 's/^SUBKIT_BOOTSTRAP_KEY=//p' "$QA_RUNTIME/$label.env")
    password=$(sed -n 's/^SUBKIT_DB_PASSWORD=//p' "$QA_RUNTIME/$label.env")
    master=$(sed -n 's/^MASTER_KEY=//p' "$QA_RUNTIME/$label.env")
    (
      cd "$operator_dir"
      exec env -i PATH="$PATH" HOME="$operator_dir/home" CONFIGURATION_DIRECTORY="$operator_dir/config" STATE_DIRECTORY="$operator_dir/state" \
        NODE_ENV=production ENGINE_LISTEN_HOST=127.0.0.1 PORT="$port" \
        DATABASE_URL="postgres://subkit:$password@127.0.0.1:$db_port/subkit" \
        MASTER_KEY="$master" SUBKIT_BOOTSTRAP_KEY="$bootstrap" LLM_PROVIDER=mock SUBKIT_ALLOW_MOCK=1 \
        OBJECT_STORAGE_ENDPOINT="http://127.0.0.1:$s3_port" OBJECT_STORAGE_REGION=us-east-1 OBJECT_STORAGE_BUCKET=subkit \
        OBJECT_STORAGE_ACCESS_KEY_ID=subkit OBJECT_STORAGE_SECRET_ACCESS_KEY="$s3_secret" OBJECT_STORAGE_PATH_STYLE=true \
        "$QA_RUNTIME/engine_linux_x64"
    ) >"$QA_RUNTIME/$label.engine.log" 2>&1 &
    local pid=$!
    engine_processes+=("$pid")
    for _ in $(seq 1 60); do
      if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
      kill -0 "$pid"
      sleep 1
    done
    curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
    return
  fi
  if [[ "$suite" == engine-settings-persistence ]]; then
    SUBKIT_ALLOW_MOCK=1 compose "$label" up -d --wait --wait-timeout 240
  else
    compose "$label" up -d --wait --wait-timeout 240
  fi
  local expected actual
  expected=$(jq -er .engine_config_digest <<<"$QA_RELEASE")
  actual=$(docker inspect "$(compose "$label" ps -q engine)" --format '{{.Image}}')
  [[ "$actual" == "$expected" ]]
  printf '%s\n' "$actual" > "$output/engine-$label-digest.txt"
  export SUBKIT_BOOTSTRAP_KEY
  SUBKIT_BOOTSTRAP_KEY=$(sed -n 's/^SUBKIT_BOOTSTRAP_KEY=//p' "$QA_RUNTIME/$label.env")
}
# Preserve the first project's bindings while allocating another project.
base_port=$SUBKIT_HOST_PORT
db_port=$SUBKIT_DB_PORT
if [[ "$suite" == cli-profile-workspaces || "$suite" == local-workspace-* || "$suite" == schedule-auto-pause ]]; then
  binary="$QA_RUNTIME/engine_linux_x64"
  if [[ ( "$suite" == local-workspace-* || "$suite" == schedule-auto-pause ) && -n "${QA_MOVE_ENGINE_BINARY:-}" ]]; then
    binary="$QA_MOVE_ENGINE_BINARY"
  else
    curl -fsSL --retry 2 "https://github.com/MikeBild/subkit/releases/download/$QA_RELEASE_TAG/engine_linux_x64" -o "$binary"
    chmod 700 "$binary"
  fi
  digest=$(jq -er '.asset_digests.engine_linux_x64 | sub("^sha256:";"")' <<<"$QA_RELEASE")
  printf '%s  %s\n' "$digest" "$binary" | sha256sum -c -
  test -x "$binary"
  printf '%s\n' "$digest" > "$output/engine-binary-sha256.txt"
  read -r second_port second_db_port first_s3 second_s3 < <(python3 - <<'PY'
from contextlib import ExitStack
import socket
with ExitStack() as stack:
    listeners = [stack.enter_context(socket.socket()) for _ in range(4)]
    for listener in listeners:
        listener.bind(("127.0.0.1", 0))
    print(*(listener.getsockname()[1] for listener in listeners))
PY
)
  if [[ ( "$suite" == local-workspace-* || "$suite" == schedule-auto-pause ) ]]; then
    if [[ "$suite" == schedule-auto-pause ]]; then
      start b "$base_port" "$db_port" "$second_s3"
      export SUBKIT_BOOTSTRAP_KEY="$QA_TARGET_BOOTSTRAP"
      printf '%s\n' "$QA_BASE" > "$QA_RUNTIME/origin"
      node qa/smoke.mjs bootstrap cockpit
      status=0
      node qa/exploratory/schedule-auto-pause/journey.mjs --critical-notification || status=$?
      if [[ -f "$QA_RUNTIME/journey.jsonl" ]] && jq -e 'select(.event=="created")' "$QA_RUNTIME/journey.jsonl" >/dev/null; then
        node qa/exploratory/schedule-auto-pause/verify-receipts.mjs || status=1
      fi
      rm -f "$QA_RUNTIME/key"
      exit "$status"
    fi
    export QA_LOCAL_LAUNCH_SECRET="$(openssl rand -hex 32)"
    start a "$base_port" "$db_port"
    export QA_WORKSPACE_MOVE_OUTPUT="$output"
    if [[ "$suite" == local-workspace-operator ]]; then
      node qa/local-workspace-move/operator.mjs
    else
      start b "$second_port" "$second_db_port" "$second_s3"
      node qa/local-workspace-move/journey.mjs
    fi
  else
    start a "$base_port" "$db_port" "$first_s3"
    start b "$second_port" "$second_db_port" "$second_s3"
    python3 qa/exploratory/cli-profile-workspaces/journey.py
  fi
else
  start a "$base_port" "$db_port"
  script=qa/settings/log-level-persistence.mjs
  node "$script" write
  export SUBKIT_API_KEY
  SUBKIT_API_KEY=$(cat "$QA_RUNTIME/operator-key")
  node "$script" overlay || true
  node "$script" restart-only || true
  unset SUBKIT_BOOTSTRAP_KEY
  compose a restart engine
  for _ in $(seq 1 90); do
    if curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null 2>&1; then break; fi
    sleep 1
  done
  curl --noproxy '*' -fsS "$QA_BASE/ready" >/dev/null
  node "$script" reopen
  node "$script" check || true
  node "$script" overlay-reopen || true
  node "$script" restart-only-reopen || true
  for stage in write reopen; do
    index=0
    while IFS=$'\t' read -r from until; do
      docker logs --since "$from" --until "$until" "$(compose a ps -q engine)" 2>&1 |
        python3 qa/evidence.py events > "$output/log-probe-$stage-$index.jsonl"
      index=$((index + 1))
    done < <(jq -r '.[]|select(.values)|[.start,.end]|@tsv' "$output/$stage.json")
  done
  python3 qa/settings/managed-receipt.py "$output" "$QA_RELEASE_TAG"
fi
