#!/usr/bin/env bash
set -euo pipefail
export QA_RUNTIME=${QA_RUNTIME:-"$PWD/.runtime"}
export QA_PROJECT=${QA_PROJECT:-subkit-qa}
export QA_BASE="http://127.0.0.1:${SUBKIT_HOST_PORT:-3000}"
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
umask 077
mkdir -p "$QA_RUNTIME/evidence" "$QA_RUNTIME/home"
storage_phase() {
  [[ -n ${QA_STORAGE_EVIDENCE:-} ]] || return 0
  python3 - "$QA_STORAGE_EVIDENCE" "$1" <<'PY' || true
import json, os, sys
from pathlib import Path
path = Path(sys.argv[1])
usage = os.statvfs(path.parent)
row = {"phase": sys.argv[2], "free_bytes": usage.f_bavail * usage.f_frsize,
       "device": os.stat(path.parent).st_dev}
path.parent.mkdir(parents=True, exist_ok=True)
with path.open("a") as stream:
    stream.write(json.dumps(row, sort_keys=True) + "\n")
PY
}
storage_phase "before_release_compose_asset"
: "${SUBKIT_IMAGE:?resolved release image required}"
bash qa/release.sh docker-compose.yml
storage_phase "after_release_compose_asset"
compose=(docker compose -p "$QA_PROJECT" -f "$QA_RUNTIME/docker-compose.yml")
if [[ -n ${QA_COMPOSE_OVERRIDE:-} ]]; then
  compose+=(-f "$QA_COMPOSE_OVERRIDE")
fi
cleanup() {
  "${compose[@]}" ps -a --format json | python3 qa/evidence.py containers > "$QA_RUNTIME/evidence/containers.jsonl" || true
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events > "$QA_RUNTIME/evidence/engine.jsonl" || true
  if [[ -f "$QA_RUNTIME/cli-debug.raw" ]]; then
    python3 qa/evidence.py cli-debug < "$QA_RUNTIME/cli-debug.raw" > "$QA_RUNTIME/evidence/cli-runtime.jsonl"
    rm -f "$QA_RUNTIME/cli-debug.raw"
  fi
  "${compose[@]}" down --volumes --remove-orphans > /dev/null
}
trap cleanup EXIT
storage_phase "before_compose_up"
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up --detach --wait --wait-timeout 360
storage_phase "after_compose_up"
node qa/smoke.mjs bootstrap "$1"
export SUBKIT_API_KEY=$(cat "$QA_RUNTIME/key")
rm "$QA_RUNTIME/key"
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  printf '::add-mask::%s\n' "$SUBKIT_API_KEY"
fi
case "$1" in
  http)
    node qa/smoke.mjs http
    if [[ ${QA_RECIPE_DRAFT_COVERAGE:-} == 1 ]]; then
      mkdir "$QA_RUNTIME/evidence/recipe-drafts"
      if ! python3 qa/coverage/recipe-draft-compatibility.py \
        --output "$QA_RUNTIME/evidence/recipe-drafts/outcomes.json" \
        --aggregate "$QA_RUNTIME/evidence/recipe-drafts/aggregate.json"; then
        printf 'Recipe draft coverage did not complete\n'
      fi
    fi
    ;;
  mcp) node qa/smoke.mjs mcp ;;
  cli)
    bash qa/release.sh subkit-linux-x64
    export HOME="$QA_RUNTIME/home" SUBKIT_ENGINE_URL="$QA_BASE" NO_UPDATE_CHECK=1 NO_COLOR=1
    export SUBKIT_DEBUG=1 SUBKIT_DEBUG_FILE="$QA_RUNTIME/cli-debug.raw"
    cli="$QA_RUNTIME/subkit-linux-x64"
    chmod +x "$cli"
    log="$QA_RUNTIME/evidence/cli.log"
    for cmd in --version health status; do
      rc=0
      "$cli" "$cmd" > "$QA_RUNTIME/cli.raw" 2>&1 || rc=$?
      printf 'subkit %s exit=%s\n' "$cmd" "$rc" >> "$log"
      if [[ "$cmd" == --version && "$rc" == 0 ]]; then
        if ! grep -Fxq -- "$QA_VERSION" "$QA_RUNTIME/cli.raw"; then
          printf 'Requested CLI version %s missing\n' "$QA_VERSION" >> "$log"
          rc=1
        fi
      fi
      if [[ "$cmd" == status && "$rc" == 0 ]]; then
        if grep -qi 'engine_ok' "$QA_RUNTIME/cli.raw"; then
          printf 'engine_ok\n' >> "$log"
        else
          printf 'engine_ok missing\n' >> "$log"
          rc=1
        fi
      fi
      python3 qa/evidence.py cli < "$QA_RUNTIME/cli.raw" >> "$log"
      rm "$QA_RUNTIME/cli.raw"
      (( rc == 0 ))
    done
    cat "$log"
    python3 qa/spec-result.py \
      --case cli-operator-engine-state \
      --title "Operator checks engine state through the release CLI" \
      --step release-cli-version-health-status \
      --action "Run $QA_RELEASE_TAG release CLI --version, health and status against an isolated engine" \
      --expected "CLI reports version $QA_VERSION, all commands exit successfully, and status reports engine_ok" \
      --actual "CLI reported version $QA_VERSION. Health and status completed successfully and engine_ok was present" \
      --status passed \
      --evidence "cli.log; cli-runtime.jsonl"
    python3 qa/cli/profile-recovery.py "$cli"
    export SUBKIT_CLI="$cli"
    lifecycle_rc=0
    for journey in knowledge-lifecycle schedules-lifecycle; do
      rc=0
      python3 "qa/cli/$journey.py" || rc=$?
      printf '%s exit=%s\n' "$journey" "$rc" | tee -a "$log"
      (( rc == 0 )) || lifecycle_rc=1
    done
    (( lifecycle_rc == 0 ))
    ;;
  cockpit)
    node qa/cockpit.mjs
    ;;
  *) exit 2 ;;
esac
