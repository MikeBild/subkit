# cockpit-source-unchanged-review-date-disables-save

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unchanged review date cannot be resubmitted, and changing it enables the save action.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An unchanged review date cannot be resubmitted, and changing it enables the save action.

Harness: [`qa/exploratory/cockpit-source-maintenance/journey.mjs`](../../../qa/exploratory/cockpit-source-maintenance/journey.mjs)
