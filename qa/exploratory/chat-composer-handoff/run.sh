#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../../.." && pwd)
test "$(uname -s)" = Linux
test "${GITHUB_ACTIONS:-}" != true
cd "$root"
bash -n qa/exploratory/chat-composer-handoff/run.sh
node --check qa/exploratory/chat-composer-handoff/cases.mjs
if ! node -e 'require.resolve("playwright", {paths: ["./qa"]})' >/dev/null 2>&1; then
  echo "chat-composer requires Playwright; run npm ci --prefix qa" >&2
  exit 77
fi
output=$(realpath -m "${1:?Supply an empty output directory}")
mkdir -p "$output"
test -z "$(ls -A "$output")"
runtime=$(mktemp -d)
project="subkit-composer-${runtime##*.}"
project=${project,,}
mkdir -p "$runtime"/{home,config,state,evidence,docker}
printf '{}\n' >"$runtime/docker/config.json"
export DOCKER_CONFIG="$runtime/docker"
compose=(docker compose -p "$project" -f "$runtime/evidence/docker-compose.yml" -f qa/exploratory/keyboard-cockpit/compose.yml)
started=$(date +%s)
cleanup() {
  if [ -n "${pid:-}" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  local down=0 remaining
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/cloud/audit-engine-evidence.py > "$output/engine-http.jsonl" || true
  "${compose[@]}" logs --no-color --no-log-prefix engine 2>/dev/null | python3 qa/evidence.py events > "$output/engine.jsonl" || true
  "${compose[@]}" down --volumes --remove-orphans >/dev/null || down=$?
  remaining=$( { docker ps -aq --filter "label=com.docker.compose.project=$project"
    docker volume ls -q --filter "label=com.docker.compose.project=$project"
    docker network ls -q --filter "label=com.docker.compose.project=$project"; } | wc -l)
  printf '{"compose_down_exit":%s,"remaining_project_resources":%s}\n' "$down" "$remaining" > "$output/teardown.json"
  printf '{"wall_seconds":%s}\n' "$(( $(date +%s) - started ))" > "$output/runtime.json"
  rm -rf "$runtime"
  if (( down || remaining )); then exit 1; fi
}
trap cleanup EXIT
: "${QA_RELEASE:?runner must supply an already resolved published release}"
tag=$(python3 -c 'import json,sys; release=json.loads(sys.argv[1]); tag=release.get("tag"); assert isinstance(tag,str) and tag.startswith("v"); print(tag)' "$QA_RELEASE")
if [ -n "${QA_RELEASE_TAG:-}" ] && [ "$QA_RELEASE_TAG" != "$tag" ]; then
  echo "QA_RELEASE_TAG differs from resolved QA_RELEASE tag" >&2
  exit 77
fi
: "${SUBKIT_IMAGE:?runner must supply the resolved release image}"
: "${QA_CHROMIUM_EXECUTABLE:=/usr/bin/chromium}"
if [ ! -x "$QA_CHROMIUM_EXECUTABLE" ]; then
  echo "chat-composer requires an executable Chromium at QA_CHROMIUM_EXECUTABLE" >&2
  exit 77
fi
export QA_RUNTIME="$runtime" QA_RESULTS="$output" QA_RELEASE_TAG="$tag" QA_CHROMIUM_EXECUTABLE
GITHUB_OUTPUT="$runtime/resolved.out" python3 qa/release.py resolve
cp "$runtime/evidence"/SHA256SUMS{,.sig} "$runtime/evidence/release.json" "$output/"
export SUBKIT_BOOTSTRAP_KEY=$(openssl rand -hex 32)
export SUBKIT_DB_PASSWORD=$(openssl rand -hex 24)
export MASTER_KEY=$(openssl rand -hex 32)
digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["engine_linux_x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
cli="$runtime/subkit-linux-x64"
curl -fsSL --retry 3 "https://github.com/MikeBild/subkit/releases/download/$tag/subkit-linux-x64" -o "$cli"
cli_digest=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["asset_digests"]["subkit-linux-x64"].removeprefix("sha256:"))' "$runtime/evidence/release.json")
printf '%s  %s\n' "$cli_digest" "$cli" | sha256sum -c -
chmod 700 "$cli"
bash "$root/qa/lib/cli-subject-version.sh" "$("$cli" --version)"
SUBKIT_ALLOW_MOCK=1 "${compose[@]}" up -d --wait --wait-timeout 240
export QA_BASE="http://$("${compose[@]}" port engine 3000)"
export QA_ENGINE_BINARY_SHA=$("${compose[@]}" exec -T engine sha256sum /usr/local/bin/engine.bin | cut -d' ' -f1)
test "$QA_ENGINE_BINARY_SHA" = "$digest"
export QA_ENGINE_ID=$(docker inspect --format '{{.Image}}' "$("${compose[@]}" ps -q engine)")
expected_image_id=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["engine_config_digest"])' "$runtime/evidence/release.json")
test "$QA_ENGINE_ID" = "$expected_image_id"
python3 - "$runtime/evidence/release.json" "$output/release-verification.json" "$digest" <<'PYVERIFY'
import json
import sys
from pathlib import Path
release = json.loads(Path(sys.argv[1]).read_text())
Path(sys.argv[2]).write_text(json.dumps({
    "release_id": release["release_id"], "tag": release["tag"],
    "product_commit": release["product_commit"],
    "release_manifest_signatures_verified": True,
    "engine_sha256_verified_against_signed_manifest": sys.argv[3],
    "engine_config_digest": release["engine_config_digest"],
}, indent=2) + "\n")
PYVERIFY
export QA_CLI_SHA="$cli_digest" QA_COMPOSER_CLI="$cli"
export QA_COMPOSER_ENGINE_CONTAINER=$("${compose[@]}" ps -q engine)
export QA_MACHINE_SHA=$(sha256sum /etc/machine-id | cut -d' ' -f1)
result=0
node qa/exploratory/chat-composer-handoff/cases.mjs || result=$?
if [[ ${QA_CHAT_ATTACHMENT_PRIVACY:-0} == 1 || ${QA_CHAT_ATTACHMENT_SIZE:-0} == 1 || ${QA_CHAT_ATTACHMENT_EXISTING_SIZE:-0} == 1 ]]; then
  cp "$output/observations.json" "$output/result.json"
  exit "$result"
fi
python3 - "$output/observations.json" "$output/spec-results.json" "$tag" <<'PYRESULTS'
import json
import sys
from pathlib import Path
source, destination = map(Path, sys.argv[1:3])
tag = sys.argv[3]
mapping = {
    "focus-offers-new-file": "chat-composer-discover-staged-file-on-focus",
    "remove-one-pending-file": "chat-composer-remove-one-pending-entry-without-deleting-original",
    "selective-conversation-handoff": "chat-composer-claim-only-selected-files",
    "restage-selected-file": "chat-composer-restage-renews-without-duplicate",
    "own-stale-selection-is-atomic": "chat-composer-reject-stale-selection-atomically",
    "recover-at-ten-file-capacity": "chat-composer-capacity-recovery-preserves-queue",
}
report = json.loads(source.read_text())
rows = {row.get("id"): row for row in report.get("cases", []) if isinstance(row, dict)}
cases = []
for short_id, case_id in mapping.items():
    row = rows.get(short_id, {})
    raw = row.get("status", "blocked")
    status = {"passed": "passed", "needs_triage": "inconclusive",
              "failed": "failed", "blocked": "blocked"}.get(raw, "failed")
    observed = {"outcome_status": raw, "observations": row.get("observations", {})}
    if row.get("error"):
        observed["diagnostic"] = row["error"]
    cases.append({"id": case_id, "status": status, "steps": [{
        "id": "composer-readback",
        "action": "Execute the disposable Cockpit composer journey and read its independent API/UI state.",
        "expected": row.get("expected", "The documented composer outcome persists."),
        "actual": observed, "status": status, "evidence": "observations.json",
    }]})
Path(destination).write_text(json.dumps({"schema_version": 1, "release": tag, "cases": cases}, indent=2) + "\n")
PYRESULTS
exit "$result"
