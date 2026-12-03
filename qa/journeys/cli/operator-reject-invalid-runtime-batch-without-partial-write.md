# operator-reject-invalid-runtime-batch-without-partial-write

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Operator rejects a mixed invalid config batch without a partial write  
**Who:** Engine operator  
**Given:** Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, separate synthetic operator identities. Chromium reopened HTTP responses.  
**When:** Submit a global revision with a valid log level and an invalid ring size, then reopen from the second operator.  
**Read back through:** Public HTTP and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The mixed batch returns HTTP 422, creates no revision and leaves the effective setting unchanged.

Harness: [`qa/exploratory/operator-config-conflicts/journey.mjs`](../../../qa/exploratory/operator-config-conflicts/journey.mjs)
