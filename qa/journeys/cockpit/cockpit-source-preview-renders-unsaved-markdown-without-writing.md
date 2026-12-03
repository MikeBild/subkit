# cockpit-source-preview-renders-unsaved-markdown-without-writing

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preview renders a draft heading without replacing the saved source text.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Preview renders a draft heading without replacing the saved source text.

Harness: [`qa/exploratory/cockpit-source-inspection/journey.mjs`](../../../qa/exploratory/cockpit-source-inspection/journey.mjs)
