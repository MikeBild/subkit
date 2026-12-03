#!/usr/bin/env bash
# Parse the checked-in standalone native harnesses without loading AppKit.
set -euo pipefail
command -v swiftc >/dev/null || { echo 'Required Linux Swift compiler unavailable.' >&2; exit 1; }
swiftc --version
files=$(git ls-files -- 'qa/desktop/*.swift')
[[ -n "$files" ]]
count=0
while IFS= read -r file; do
  swiftc -frontend -parse "$file"
  count=$((count + 1))
done <<< "$files"
printf '{"status":"passed","checked":"swift-front-end-parse","file_count":%s}\n' "$count"
