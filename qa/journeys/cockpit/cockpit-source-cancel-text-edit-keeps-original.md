# cockpit-source-cancel-text-edit-keeps-original

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Cancelling a modified body clears the draft without changing the independent stored source.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Cancelling a modified body clears the draft without changing the independent stored source.

Harness: [`qa/exploratory/cockpit-source-maintenance/journey.mjs`](../../../qa/exploratory/cockpit-source-maintenance/journey.mjs)
