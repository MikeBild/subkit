# cockpit-guide-pager-returns-to-previous-chapter

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The Previous card returns the reader to the stated chapter.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback. The external destination is stubbed.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/cockpit/src/pages/docs.tsx:690-710,788-804. The Previous card returns the reader to the stated chapter.

Harness: [`qa/exploratory/cockpit-guide-reading/journey.mjs`](../../../qa/exploratory/cockpit-guide-reading/journey.mjs)
