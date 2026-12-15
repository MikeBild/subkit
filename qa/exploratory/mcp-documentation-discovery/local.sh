#!/usr/bin/env bash
set -euo pipefail
dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(git -C "$dir" rev-parse --show-toplevel)
exec bash "$root/qa/lib/staged-http-journey.sh" --pinned-mcp "$dir" "$@"
