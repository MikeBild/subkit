# cockpit-source-add-form-requires-nonempty-content

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A text source without content remains unsaved, and the filled form subsequently creates the intended document.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A text source without content remains unsaved, and the filled form subsequently creates the intended document.

Harness: [`qa/exploratory/cockpit-source-maintenance/journey.mjs`](../../../qa/exploratory/cockpit-source-maintenance/journey.mjs)
