#!/usr/bin/env bash
# AC-4 runs on the Docker host of journeys.yml.
set -euo pipefail
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/release-pin.sh"
source "$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)/qa/lib/launcher.sh"
reservation=${2:-${1:?Supply a reserved evidence directory}/reservation.json}
qa_launcher_begin "$(dirname "${BASH_SOURCE[0]}")" "$1" "$reservation"
python3 qa/release.py resolve-tag "$QA_PIN_TAG"
qa_launcher_assert_release "$QA_PIN_COMMIT"

export SUBKIT_IMAGE="$QA_PIN_ENGINE_IMAGE" QA_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY"
if [[ $QA_PIN_TAG != *-main.* ]]; then
  [[ $SUBKIT_IMAGE == *@sha256:* ]]
fi
# Bind only the fixture, its interpreter, and its start journal. UID 1001 in the
# release image must be able to append to the file inside our private run directory.
touch "$QA_RUNTIME/starts.jsonl"
chmod 666 "$QA_RUNTIME/starts.jsonl"
jq -n --arg node "$(realpath "$(command -v node)")" --arg fixture "$PWD/qa/lib/fixtures/env-dump-mcp.mjs" \
  --arg marker "$QA_RUNTIME/starts.jsonl" '{services:{engine:{volumes:[
    ($node + ":/tmp/qa-node:ro"), ($fixture + ":/tmp/env-dump-mcp.mjs:ro"),
    ($marker + ":/tmp/qa-stdio-starts.jsonl:rw")],
    healthcheck:{test:["CMD","curl","-fsS","http://127.0.0.1:3000/ready"]}}}}' > "$QA_RUNTIME/fixture.json"
QA_LAUNCHER_COMPOSE+=(-f "$QA_RUNTIME/fixture.json")
QA_DATABASE_MODE=compose
QA_OBJECT_STORAGE_MODE=compose
env SUBKIT_ALLOW_MOCK=1 "${QA_LAUNCHER_COMPOSE[@]}" up -d --wait --wait-timeout 180 engine
if [[ $QA_PIN_TAG == *-main.* ]]; then
  expected_image=$(bash qa/lib/subject-engine-image.sh)
  running_image=$(docker inspect --format '{{.Image}}' "$("${QA_LAUNCHER_COMPOSE[@]}" ps -q engine)")
  [[ $running_image == "$expected_image" ]]
fi
QA_BASE="http://$("${QA_LAUNCHER_COMPOSE[@]}" port engine 3000)"
export QA_BASE
export QA_STDIO_NONCE="qa-stdio-$(openssl rand -hex 8)"
# Positive control in the same container, as its default user. stdin EOF stops the fixture.
"${QA_LAUNCHER_COMPOSE[@]}" exec -T -e QA_STDIO_MARKER=/tmp/qa-stdio-starts.jsonl engine \
  /tmp/qa-node /tmp/env-dump-mcp.mjs "$QA_STDIO_NONCE" </dev/null
jq -n --arg image "$SUBKIT_IMAGE" '{engine:"Docker Compose release image",image:$image}' > "$QA_RESULTS/runtime.json"
node "$QA_JOURNEY_DIR/journey.mjs"
"${QA_LAUNCHER_COMPOSE[@]}" logs --no-color --no-log-prefix engine > "$QA_RUNTIME/engine.raw"
python3 qa/lib/verify-log.py "$QA_RUNTIME/engine.raw" "$QA_RESULTS"
