# cockpit-guide-hosting-cross-section-pager-label

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A pager link crossing into another section names that destination section.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/cockpit/src/pages/docs.tsx:675-710,856-876. A pager link crossing into another section names that destination section.

Harness: [`qa/exploratory/cockpit-guide-structure/journey.mjs`](../../../qa/exploratory/cockpit-guide-structure/journey.mjs)
