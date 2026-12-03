#!/usr/bin/env bash
set -euo pipefail
directory=$(cd "$(dirname "$0")" && pwd)
exec bash "$directory/../../exploratory/installed-cockpit-positive/run.sh" \
  "${1:?Supply an empty evidence directory}" "$directory/journey.mjs"
