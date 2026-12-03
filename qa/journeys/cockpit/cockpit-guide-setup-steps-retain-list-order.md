# cockpit-guide-setup-steps-retain-list-order

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The installation checklist presents six numbered steps in their published order.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/run-the-engine.en.md:14-21. The installation checklist presents six numbered steps in their published order.

Harness: [`qa/exploratory/cockpit-guide-operational-reference/journey.mjs`](../../../qa/exploratory/cockpit-guide-operational-reference/journey.mjs)
