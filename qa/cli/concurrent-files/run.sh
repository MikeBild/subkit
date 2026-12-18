#!/usr/bin/env bash
set -euo pipefail
directory=$(cd "$(dirname "$0")" && pwd)
output=${1:?Supply an empty evidence directory}
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  mkdir -p "$output"
  printf '%s\n' '{"cases":[{"id":"cli-concurrent-file-replacements-retain-three-readable-versions","status":"blocked","reason":"Docker Compose is required"}]}' > "$output/spec-results.json"
  printf '%s\n' '{"database_started":false}' > "$output/teardown.json"
  exit 77
fi
exec bash "$directory/../../exploratory/installed-cockpit-positive/run.sh" "$output" "$directory/journey.mjs"
