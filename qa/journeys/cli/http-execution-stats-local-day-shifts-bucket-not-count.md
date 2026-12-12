# http-execution-stats-local-day-shifts-bucket-not-count

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Compare local calendar days in execution statistics  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Compare UTC, Kathmandu and a zone across midnight for one CLI-confirmed execution.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-execution-statistics-reconciliation`

**Then (acceptance criteria):**

1. Each bucket identifies the calendar day in the requested zone and contains exactly one execution.

Harness: [`qa/exploratory/execution-statistics-reconciliation/journey.mjs`](../../../qa/exploratory/execution-statistics-reconciliation/journey.mjs)
