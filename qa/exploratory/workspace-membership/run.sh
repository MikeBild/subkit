#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
export QA_COCKPIT_RESTART_SETUP="$root/qa/exploratory/member-invitation-replacement/prepare.mjs"
exec bash "$root/qa/exploratory/installed-cockpit-positive/run.sh" \
  "${1:?Provide an empty report directory}" "$root/qa/exploratory/workspace-membership/journey.mjs"
