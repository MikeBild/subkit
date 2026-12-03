# cockpit-guide-trial-result-illustration-identifies-technical-details

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The trial-result illustration alternative identifies the caller and the collapsed technical details.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/first-workflow.en.md:124. The trial-result illustration alternative identifies the caller and the collapsed technical details.

Harness: [`qa/exploratory/cockpit-guide-operational-reference/journey.mjs`](../../../qa/exploratory/cockpit-guide-operational-reference/journey.mjs)
