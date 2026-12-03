# operator-persist-upload-in-configured-filesystem-root

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen an uploaded file stored under the configured filesystem root  
**Who:** Local Engine operator  
**Given:** Managed Cloud Linux, signed Linux Engine and CLI, isolated PostgreSQL, documented local workspace Engine storage, synthetic stock-count data and loopback HTTP only.  
**When:** Start the Engine in local workspace mode with a dedicated filesystem root, upload a synthetic file, restart the Engine, read metadata and download the same file.  
**Read back through:** Signed CLI, public HTTP and filesystem readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The file identity and bytes survive the restart and its original content is under the configured root.

Harness: [`qa/exploratory/operator-runtime/journey.mjs`](../../../qa/exploratory/operator-runtime/journey.mjs)
