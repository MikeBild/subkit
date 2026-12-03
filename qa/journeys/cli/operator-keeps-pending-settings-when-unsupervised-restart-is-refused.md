# operator-keeps-pending-settings-when-unsupervised-restart-is-refused

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the pending settings after an unsupervised restart is refused  
**Who:** Engine operator  
**Given:** Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, separate synthetic operator identities. Chromium reopened the public HTTP status. The isolated launcher restarted the signed engine after its supervised exit.  
**When:** Save a restart-required revision, request system restart with the signed CLI, and reopen status as a second operator.  
**Read back through:** Public HTTP and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The unsupervised CLI restart is refused with not_supervised. The pending revision and boot identity remain unchanged.

Harness: [`qa/exploratory/operator-restart-requests/journey.mjs`](../../../qa/exploratory/operator-restart-requests/journey.mjs)
