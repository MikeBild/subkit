# cockpit-guide-external-link-preserves-reading-tab

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A Compose download link opens separately from the reading tab.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback. The external destination is stubbed.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/run-the-engine.en.md:15-18 and apps/cockpit/src/pages/docs.tsx:437-450. A Compose download link opens separately from the reading tab.

Harness: [`qa/exploratory/cockpit-guide-reading/journey.mjs`](../../../qa/exploratory/cockpit-guide-reading/journey.mjs)
