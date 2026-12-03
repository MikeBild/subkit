# cockpit-guide-image-renders-in-narrow-layout

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The overview illustration scales to the article width.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback. The external destination is stubbed.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/intro.en.md:19 and apps/cockpit/src/pages/docs.tsx:478-484. The overview illustration scales to the article width.

Harness: [`qa/exploratory/cockpit-guide-reading/journey.mjs`](../../../qa/exploratory/cockpit-guide-reading/journey.mjs)
