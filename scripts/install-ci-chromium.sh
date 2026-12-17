#!/usr/bin/env bash
set -euo pipefail

# Package mirrors can fail transiently during --with-deps. Keep tests outside this loop.
for attempt in 1 2 3; do
  if bunx --no-install playwright install --with-deps chromium; then
    exit 0
  else
    status=$?
  fi
  if (( attempt == 3 )); then
    exit "$status"
  fi
  echo "Chromium installation attempt $attempt failed (exit $status), retrying in 20s" >&2
  sleep 20
done
