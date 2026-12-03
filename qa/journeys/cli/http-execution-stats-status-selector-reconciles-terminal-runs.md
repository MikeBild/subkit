# http-execution-stats-status-selector-reconciles-terminal-runs

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Isolate a terminal outcome in execution statistics without counting runs with the opposite outcome.  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Compare status-filtered HTTP counts with two successful and one failed execution read independently through the signed CLI.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-execution-status-duration`

**Then (acceptance criteria):**

1. Status selections include only the requested terminal outcomes and the counts match the independent CLI runs.

Harness: [`qa/exploratory/execution-status-duration/journey.mjs`](../../../qa/exploratory/execution-status-duration/journey.mjs)
