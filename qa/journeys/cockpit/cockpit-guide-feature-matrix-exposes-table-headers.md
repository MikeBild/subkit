# cockpit-guide-feature-matrix-exposes-table-headers

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The workflow approval field table associates the field and description with column headings.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/first-workflow.en.md:73-78. The workflow approval field table associates the field and description with column headings.

Harness: [`qa/exploratory/cockpit-guide-structure/journey.mjs`](../../../qa/exploratory/cockpit-guide-structure/journey.mjs)
