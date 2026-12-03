# cockpit-source-list-summary-counts-filtered-sections

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Searching for a two-section bundle updates the summary to one source and two sections.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Searching for a two-section bundle updates the summary to one source and two sections.

Harness: [`qa/exploratory/cockpit-source-catalog-controls/journey.mjs`](../../../qa/exploratory/cockpit-source-catalog-controls/journey.mjs)
