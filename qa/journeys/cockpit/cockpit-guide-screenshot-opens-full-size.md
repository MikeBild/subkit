# cockpit-guide-screenshot-opens-full-size

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A guide screenshot opens its original image in a separate tab.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback. The external destination is stubbed.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/intro.en.md:19 and apps/cockpit/src/pages/docs.tsx:465-484. A guide screenshot opens its original image in a separate tab.

Harness: [`qa/exploratory/cockpit-guide-reading/journey.mjs`](../../../qa/exploratory/cockpit-guide-reading/journey.mjs)
