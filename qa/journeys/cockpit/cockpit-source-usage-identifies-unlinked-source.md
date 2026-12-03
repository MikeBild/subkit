# cockpit-source-usage-identifies-unlinked-source

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A fresh global source with no named workflow uses shows the global availability message instead of an empty unlabeled panel.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A fresh global source with no named workflow uses shows the global availability message instead of an empty unlabeled panel.

Harness: [`qa/exploratory/cockpit-source-inspection/journey.mjs`](../../../qa/exploratory/cockpit-source-inspection/journey.mjs)
