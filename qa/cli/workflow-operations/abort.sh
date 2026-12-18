#!/usr/bin/env bash
set -euo pipefail
exec bash qa/cli/workflow-operations/receipt.sh abort "${1:?Supply an evidence directory}" \
  cli-abort-running-workflow-retains-completed-checkpoint \
  cli-abort-terminal-run-preserves-final-output
