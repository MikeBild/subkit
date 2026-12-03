# cockpit-guide-overview-second-illustration-has-distinct-description

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The documentation-search illustration has its own alternative text, distinct from the dashboard illustration.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/intro.en.md:19,32. The documentation-search illustration has its own alternative text, distinct from the dashboard illustration.

Harness: [`qa/exploratory/cockpit-guide-structure/journey.mjs`](../../../qa/exploratory/cockpit-guide-structure/journey.mjs)
