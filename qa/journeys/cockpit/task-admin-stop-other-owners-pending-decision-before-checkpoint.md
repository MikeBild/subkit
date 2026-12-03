# task-admin-stop-other-owners-pending-decision-before-checkpoint

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Stop a member’s run before its pending dispatch decision can reach the checkpoint  
**Who:** Workspace administrator  
**Given:** Signed Linux engine, separate synthetic Chromium sessions and read-only loopback receiver.  
**When:** As a separate admin open the member’s waiting run and select Stop run. Reopen the run as its owner.  
**Read back through:** Cockpit with independent HTTP and receiver readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The original run is aborted, remains readable, and no follow-on checkpoint is dispatched.

Harness: [`qa/exploratory/task-pending-decision/journey.mjs`](../../../qa/exploratory/task-pending-decision/journey.mjs)
