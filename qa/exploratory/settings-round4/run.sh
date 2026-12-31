#!/usr/bin/env bash
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
cd "$(dirname "$0")/../../.."
umask 077

export QA_RUNTIME
QA_RUNTIME="$(mktemp -d "${QA_OUTPUT_ROOT:-/tmp}/subkit-settings-round4.XXXXXX")"
export GITHUB_OUTPUT="$QA_RUNTIME/resolved"
host_port="${QA_HOST_PORT:-19921}"
db_port="${QA_DB_PORT:-19922}"
project="subkit-overlay4-${QA_RUNTIME##*.}"
project="${project,,}"
export QA_BASE="http://127.0.0.1:$host_port"
env_file="$QA_RUNTIME/.env"
evidence="$QA_RUNTIME/evidence"
compose=(docker compose --env-file "$env_file" -p "$project" -f "$evidence/docker-compose.yml"
  -f qa/exploratory/workspace-preferences/loopback.yml)
git diff --quiet HEAD -- qa/exploratory/settings-round4 qa/exploratory/engine-request-proof.mjs qa/exploratory/workspace-preferences/loopback.yml
git ls-files --error-unmatch qa/exploratory/settings-round4/{run.sh,journey.mjs} >/dev/null
mkdir -p "$evidence"
git rev-parse HEAD >"$evidence/qa-commit.txt"
sha256sum qa/exploratory/settings-round4/{run.sh,journey.mjs} qa/exploratory/engine-request-proof.mjs qa/exploratory/workspace-preferences/loopback.yml >"$evidence/harness-sha256.txt"
printf 'Evidence directory %s\n' "$evidence"

cleanup() {
  local exit_code=$?
  trap - EXIT
  if [[ -f "$env_file" ]]; then
    local down=0
    "${compose[@]}" down --volumes >"$QA_RUNTIME/cleanup.log" 2>&1 || down=$?
    rm -f "$env_file"
    python3 - "$project" "$down" >"$evidence/teardown.json" <<'PY' || exit_code=1
import json
import subprocess
import sys
project = sys.argv[1]
label = "label=com.docker.compose.project=" + project
commands = {"containers": ["ps", "-aq"], "volumes": ["volume", "ls", "-q"], "networks": ["network", "ls", "-q"]}
remaining = {kind: subprocess.check_output(["docker", *command, "--filter", label], text=True).splitlines()
             for kind, command in commands.items()}
print(json.dumps({"project": project, "compose_down_exit": int(sys.argv[2]), "remaining": remaining,
                  "private_env_removed": True}, indent=2))
if any(remaining.values()) or sys.argv[2] != "0":
    sys.exit(1)
PY
  fi
  printf '%s\n' "$exit_code" >"$evidence/exit-code.txt"
  exit "$exit_code"
}
if [[ -n "${QA_RELEASE:-}" ]]; then
  python3 qa/release.py resolve
else
  python3 qa/release.py resolve-tag "${QA_RELEASE_TAG:-$QA_PIN_TAG}"
fi
export QA_RELEASE
QA_RELEASE="$(cat "$evidence/release.json")"
python3 qa/release.py download subkit-linux-x64
export QA_CLI="$QA_RUNTIME/subkit-linux-x64"
chmod +x "$QA_CLI"
sha256sum "$QA_CLI" | cut -d' ' -f1 >"$evidence/cli-sha256.txt"
npm ci --prefix qa --cache "$QA_RUNTIME/npm-cache"
export SUBKIT_BOOTSTRAP_KEY
SUBKIT_BOOTSTRAP_KEY="$(openssl rand -hex 32)"
{
  printf 'SUBKIT_IMAGE=%s\n' "$(jq -r .engine_image "$evidence/release.json")"
  printf 'SUBKIT_HOST_PORT=%s\nSUBKIT_DB_PORT=%s\nBIND_ADDRESS=127.0.0.1\n' "$host_port" "$db_port"
  printf 'SUBKIT_BOOTSTRAP_KEY=%s\nSUBKIT_DB_PASSWORD=%s\nMASTER_KEY=%s\n' "$SUBKIT_BOOTSTRAP_KEY" \
    "$(openssl rand -hex 24)" "$(openssl rand -hex 32)"
} >"$env_file"
trap cleanup EXIT
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait >"$QA_RUNTIME/compose.log" 2>&1
image="$(docker inspect "$("${compose[@]}" ps -q engine)" --format '{{.Image}}')"
test "$image" = "$(jq -r .engine_config_digest "$evidence/release.json")"
printf '%s\n' "$image" >"$evidence/running-image-config-digest.txt"
export QA_ENGINE_CONTAINER="$("${compose[@]}" ps -q engine)"
node qa/exploratory/settings-round4/journey.mjs
