# cockpit-guide-first-chapter-has-no-previous-page

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The first chapter offers onward navigation but no previous chapter.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/intro.en.md:2-6; apps/cockpit/src/pages/docs.tsx:779-804. The first chapter offers onward navigation but no previous chapter.

Harness: [`qa/exploratory/cockpit-guide-structure/journey.mjs`](../../../qa/exploratory/cockpit-guide-structure/journey.mjs)
