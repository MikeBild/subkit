#!/usr/bin/env bash
# Called through qa/exploratory/<case-id>/local.sh. The signed journey runs on macOS.
set -euo pipefail
case_dir=$(cd "$(dirname "$0")" && pwd)
exec python3 "$case_dir/../../desktop/nightly/vault_browser.py" dispatch "${case_dir##*/}" "$@"
