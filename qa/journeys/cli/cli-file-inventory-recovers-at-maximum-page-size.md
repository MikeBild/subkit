# cli-file-inventory-recovers-at-maximum-page-size

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover the file inventory at the maximum page size  
**Who:** File inventory operator  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Request an inventory page of 101, recover with 100 and follow the continuation. Compare both pages and the complete set of fixture IDs against an independent HTTP identity.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `cli-workflow-boundaries`

**Then (acceptance criteria):**

1. Limit 101 returns HTTP 400 bad_request without a page. Limit 100 returns exactly 100 stored IDs and its continuation returns the one remaining file.

Harness: [`qa/cli/workflow-operations/boundaries.mjs`](../../../qa/cli/workflow-operations/boundaries.mjs)
