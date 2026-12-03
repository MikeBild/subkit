# cockpit-source-edit-text-keeps-identity

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Saving a new text revision preserves the source identity and independently reopens the updated document.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Saving a new text revision preserves the source identity and independently reopens the updated document.

Harness: [`qa/exploratory/cockpit-source-maintenance/journey.mjs`](../../../qa/exploratory/cockpit-source-maintenance/journey.mjs)
