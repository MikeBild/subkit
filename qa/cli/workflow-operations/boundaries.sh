#!/usr/bin/env bash
set -euo pipefail
exec bash qa/cli/workflow-operations/receipt.sh boundaries "${1:?Supply an evidence directory}" \
  cli-file-inventory-recovers-at-maximum-page-size \
  cli-execution-window-partitions-offset-boundary \
  cli-expiring-key-recover-scheduled-caller \
  cli-download-uses-original-unicode-filename-by-default
