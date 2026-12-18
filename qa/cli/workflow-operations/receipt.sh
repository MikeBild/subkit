#!/usr/bin/env bash
# Receipt suite wrapper: receipt.sh <scenario> <evidence-dir> <case-id>...
# Runs one receipt scenario of journey.mjs and writes spec-results.json with a
# verdict for every listed case. Without Docker Compose it writes blocked
# verdicts and a no-start teardown receipt and exits 77.
set -euo pipefail
scenario=${1:?Supply a receipt scenario}
output=${2:?Supply an evidence directory}
shift 2
(( $# > 0 )) || { echo 'Supply at least one case id' >&2; exit 2; }
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  mkdir -p "$output"
  node --input-type=module - "$output" "$@" <<'JS'
import { writeFileSync } from 'node:fs';
const [output, ...ids] = process.argv.slice(2);
const cases = ids.map(id => ({ id, status: 'blocked', reason: 'Docker Compose is required' }));
writeFileSync(output + '/spec-results.json', JSON.stringify({ cases }) + '\n');
JS
  printf '%s\n' '{"database_started":false}' > "$output/teardown.json"
  exit 77
fi
status=0
QA_CLI_OPERATIONS_SCENARIO="$scenario" bash qa/cli/workflow-operations/run.sh "$output" || status=$?
if [[ -f "$output/result.json" ]]; then
  node --input-type=module - "$output" "$@" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const [output, ...ids] = process.argv.slice(2);
const receipt = JSON.parse(readFileSync(output + '/result.json', 'utf8'));
for (const id of ids) {
  if (!receipt.cases.some(row => row.id === id)) receipt.cases.push({ id, status: 'blocked', reason: receipt.fixture_error || 'Setup stopped before the case ran' });
}
writeFileSync(output + '/spec-results.json', JSON.stringify(receipt, null, 2) + '\n');
JS
fi
exit "$status"
