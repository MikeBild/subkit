# operator-retry-concurrent-runtime-revision-without-lost-changes

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retry a stale concurrent settings change without losing either edit  
**Who:** Engine operator  
**Given:** Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, separate synthetic operator identities. Chromium reopened HTTP responses.  
**When:** Use two operators to read the same revision and concurrently submit different supported setting changes. The stale operator reloads and retries. Activate the merged revision.  
**Read back through:** Public HTTP and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A stale writer gets 409, can save from the new baseline and both changes become effective without mutating the first revision.

Harness: [`qa/exploratory/operator-config-conflicts/journey.mjs`](../../../qa/exploratory/operator-config-conflicts/journey.mjs)
