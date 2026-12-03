#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
output=${1:?Supply an empty evidence output directory}
: "${QA_RELEASE:?runner must supply resolved release metadata}"
tag=$(python3 -c 'import json,sys; print(json.loads(sys.argv[1])["tag"])' "$QA_RELEASE")
export QA_RELEASE_TAG="$tag"
run_status=0
bash "$root/qa/airtable/run.sh" "$output" || run_status=$?
if [[ ! -s "$output/observations.json" ]]; then
  if (( run_status == 0 )); then run_status=1; fi
  exit "$run_status"
fi
python3 - "$output/observations.json" "$tag" <<'PY'
import json, sys
if json.load(open(sys.argv[1])).get("release") != sys.argv[2]:
    raise SystemExit("Airtable observations release differs from resolved release")
PY
node "$root/qa/cloud/airtable-receipt.mjs" "$output/observations.json" "$output/spec-results.json"
exit "$run_status"
