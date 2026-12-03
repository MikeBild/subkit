#!/usr/bin/env bash
# Run only on a managed Linux worker with a resolved signed release.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
output=${1:?supply an empty evidence directory}
export QA_WORKSPACE_LANGUAGE_TASK=1
exec bash "$root/qa/task-personas/run.sh" "$output" workspace-language-task
