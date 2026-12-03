# cockpit-source-list-category-filter-excludes-other-block

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The category chip filters out sources from the other block while leaving the selected records in their stored category.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The category chip filters out sources from the other block while leaving the selected records in their stored category.

Harness: [`qa/exploratory/cockpit-source-catalog-controls/journey.mjs`](../../../qa/exploratory/cockpit-source-catalog-controls/journey.mjs)
