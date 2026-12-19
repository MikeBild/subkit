# cli-file-inventory-recovers-at-maximum-page-size

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover the file inventory at the maximum page size  
**Who:** File inventory operator  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Request an inventory page of 101, recover with 100 and follow the continuation. Compare both pages and the complete set of fixture IDs against an independent HTTP identity.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated, known to fail · suite `cli-workflow-boundaries` · The file inventory skips files at the page boundary. GET /v1/files returns the last visible row's created_at (millisecond ISO) as next_cursor and continues with created_at < cursor (apps/engine/src/files/service/read.ts), so a file created in the same millisecond as the 100th row is never listed. With 101 files uploaded in concurrent batches of 8, the limit-100 continuation returned no rows on the signed CLI and the independent HTTP reader while HTTP reported total 101, in 3 of 8 live runs on main@df0184de0; each time the missing file had the same created_at millisecond as the last visible row.

**Then (acceptance criteria):**

1. Limit 101 returns HTTP 400 bad_request without a page. Limit 100 returns exactly 100 stored IDs and its continuation returns the one remaining file.

Harness: [`qa/cli/workflow-operations/boundaries.mjs`](../../../qa/cli/workflow-operations/boundaries.mjs)
