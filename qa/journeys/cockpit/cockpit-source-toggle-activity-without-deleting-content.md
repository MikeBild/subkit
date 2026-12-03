# cockpit-source-toggle-activity-without-deleting-content

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Toggling active status off and on preserves the original document and source identity.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Toggling active status off and on preserves the original document and source identity.

Harness: [`qa/exploratory/cockpit-source-maintenance/journey.mjs`](../../../qa/exploratory/cockpit-source-maintenance/journey.mjs)
