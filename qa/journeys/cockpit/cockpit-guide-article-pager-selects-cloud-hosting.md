# cockpit-guide-article-pager-selects-cloud-hosting

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A reader can select the Cloud branch directly from the introduction article pager.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/intro.en.md:24-29. A reader can select the Cloud branch directly from the introduction article pager.

Harness: [`qa/exploratory/cockpit-guide-structure/journey.mjs`](../../../qa/exploratory/cockpit-guide-structure/journey.mjs)
