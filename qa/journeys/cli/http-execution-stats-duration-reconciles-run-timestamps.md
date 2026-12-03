# http-execution-stats-duration-reconciles-run-timestamps

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile reported execution duration totals and extrema with persisted run timestamps.  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Calculate elapsed durations from independently read CLI start and finish timestamps and compare the HTTP statistics.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-execution-status-duration`

**Then (acceptance criteria):**

1. Execution report duration totals, average and maximum match independently read persisted start and finish times within timestamp display precision.

Harness: [`qa/exploratory/execution-status-duration/journey.mjs`](../../../qa/exploratory/execution-status-duration/journey.mjs)
