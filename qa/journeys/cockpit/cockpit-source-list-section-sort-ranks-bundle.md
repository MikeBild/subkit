# cockpit-source-list-section-sort-ranks-bundle

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Sorting by sections ranks the two-document bundle ahead of sources with one section.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Sorting by sections ranks the two-document bundle ahead of sources with one section.

Harness: [`qa/exploratory/cockpit-source-catalog-controls/journey.mjs`](../../../qa/exploratory/cockpit-source-catalog-controls/journey.mjs)
