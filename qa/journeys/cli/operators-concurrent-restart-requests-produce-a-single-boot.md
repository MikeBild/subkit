# operators-concurrent-restart-requests-produce-a-single-boot

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an overlapping restart and wait for the accepted boot to apply the saved setting  
**Who:** Engine operator  
**Given:** Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, separate synthetic operator identities. Chromium reopened the public HTTP status. The isolated launcher restarted the signed engine after its supervised exit.  
**When:** Declare the supervisor, start the CLI waiter, then submit a second request as another operator after observing the acceptance. Reopen through the supervisor restart and read the active setting.  
**Read back through:** Public HTTP and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The second operator receives restart_in_progress. The accepted request ends the old process with code 75 and the CLI succeeds after the new process applies the saved revision.

Harness: [`qa/exploratory/operator-restart-requests/journey.mjs`](../../../qa/exploratory/operator-restart-requests/journey.mjs)
