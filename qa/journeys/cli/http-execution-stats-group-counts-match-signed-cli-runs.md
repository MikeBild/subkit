# http-execution-stats-group-counts-match-signed-cli-runs

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile grouped workflow run counts against individual signed CLI receipts.  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Run two saved workflows and independently read three distinct execution IDs with the signed CLI. Request HTTP statistics grouped by workflow and status and repeat with a workflow filter.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-execution-statistics-reconciliation`

**Then (acceptance criteria):**

1. The group totals by workflow and status and the workflow-filtered grand total reconcile with independent CLI run receipts.

Harness: [`qa/exploratory/execution-statistics-reconciliation/journey.mjs`](../../../qa/exploratory/execution-statistics-reconciliation/journey.mjs)
