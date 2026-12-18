#!/usr/bin/env bash
set -euo pipefail
exec bash qa/cli/workflow-operations/receipt.sh documents "${1:?Supply an evidence directory}" \
  cli-deliver-two-distinct-named-documents-in-one-run \
  cli-download-binary-to-slow-pipeline-without-corruption \
  cli-download-invalid-destination-reports-recoverable-error
