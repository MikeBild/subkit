# task-owner-resume-paused-pending-decision-in-fresh-session

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Resume the same pending dispatch decision after pausing and signing in again  
**Who:** Task owner  
**Given:** Signed Linux engine, separate synthetic Chromium sessions and read-only loopback receiver.  
**When:** Pause the waiting task, close the browser context, sign in again, resume and choose Queue Blue in the original run.  
**Read back through:** Cockpit with independent HTTP and receiver readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Resume makes the pending decision available and the selected checkpoint runs on the original run.

Harness: [`qa/exploratory/task-pending-decision/journey.mjs`](../../../qa/exploratory/task-pending-decision/journey.mjs)
