# cockpit-source-facts-expose-stable-reference

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The source facts include a reusable source reference derived from the stored slug and the same record ID.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The source facts include a reusable source reference derived from the stored slug and the same record ID.

Harness: [`qa/exploratory/cockpit-source-inspection/journey.mjs`](../../../qa/exploratory/cockpit-source-inspection/journey.mjs)
