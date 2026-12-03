#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
export QA_WORKSPACE_PREFERENCES_JOURNEY="$root/qa/exploratory/workspace-language/journey.mjs"
exec "$root/qa/exploratory/workspace-preferences/run.sh"
