# cockpit-source-section-raw-mode-keeps-selected-document

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Turning raw mode on and off within a selected section leaves the same document selected.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Turning raw mode on and off within a selected section leaves the same document selected.

Harness: [`qa/exploratory/cockpit-source-inspection/journey.mjs`](../../../qa/exploratory/cockpit-source-inspection/journey.mjs)
