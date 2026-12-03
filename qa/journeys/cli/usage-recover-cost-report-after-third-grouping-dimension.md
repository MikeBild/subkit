# usage-recover-cost-report-after-third-grouping-dimension

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Restore a cost report after hitting the grouping limit  
**Who:** Workspace Usage administrator  
**Given:** Isolated managed Linux Engine and CLI, synthetic persisted metering only.  
**When:** Request two dimensions, exceed the limit, remove the third dimension and retry in a fresh CLI process.  
**Read back through:** Signed Linux CLI and HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two dimensions return two cost groups. A third returns HTTP 400 with group_by_too_many. Removing it restores the same cost report.

Harness: [`qa/usage-query/journey.mjs`](../../../qa/usage-query/journey.mjs)
