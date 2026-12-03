# cockpit-guide-narrow-toc-can-collapse-without-losing-article

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A narrow reader can close the section list while keeping the current article visible.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/cockpit/src/components/cockpit/patterns/reading.tsx:72-104. A narrow reader can close the section list while keeping the current article visible.

Harness: [`qa/exploratory/cockpit-guide-operational-reference/journey.mjs`](../../../qa/exploratory/cockpit-guide-operational-reference/journey.mjs)
