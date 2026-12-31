#!/usr/bin/env bash
# The signed subject tag binds the revision; the binary prints its package version.
set -euo pipefail
version=$(python3 -c 'import json,os; value=json.loads(os.environ["QA_RELEASE"]); version=value["version"]; assert isinstance(version,str) and version; print(version)')
test "$(python3 "$(dirname "${BASH_SOURCE[0]}")/subject_version.py")" = "$version"
test "${1:?Supply the observed CLI version}" = "$version"
