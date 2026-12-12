#!/usr/bin/env bash
set -euo pipefail
output=${1:?Supply an evidence directory}
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  mkdir -p "$output"
  printf '%s\n' '{"cases":[{"id":"cli-abort-running-workflow-retains-completed-checkpoint","status":"blocked","reason":"Docker Compose is required"},{"id":"cli-abort-terminal-run-preserves-final-output","status":"blocked","reason":"Docker Compose is required"}]}' > "$output/spec-results.json"
  printf '%s\n' '{"database_started":false}' > "$output/teardown.json"
  exit 77
fi
status=0
QA_CLI_OPERATIONS_SCENARIO=abort bash qa/cli/workflow-operations/run.sh "$output" || status=$?
if [[ -f "$output/result.json" ]]; then
  node --input-type=module - "$output" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const output = process.argv[2];
const receipt = JSON.parse(readFileSync(output + '/result.json', 'utf8'));
for (const id of ['cli-abort-running-workflow-retains-completed-checkpoint', 'cli-abort-terminal-run-preserves-final-output']) {
  if (!receipt.cases.some(row => row.id === id)) receipt.cases.push({ id, status: 'blocked', reason: receipt.fixture_error || 'Setup stopped before the case ran' });
}
writeFileSync(output + '/spec-results.json', JSON.stringify(receipt, null, 2) + '\n');
JS
fi
exit "$status"
