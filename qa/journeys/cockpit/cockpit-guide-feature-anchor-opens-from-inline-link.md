# cockpit-guide-feature-anchor-opens-from-inline-link

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The inline feature index link opens its referenced section.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium with loopback signed Engine and independent tab readback. The external destination is stubbed.  
**When:** Use the visible Cockpit controls and verify the rendered destination or layout.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness · [#946](https://github.com/MikeBild/subkit/issues/946)

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/intro.en.md:29-30 and apps/cockpit/src/pages/docs.tsx:424-436. The inline feature index link opens its referenced section.

Harness: [`qa/exploratory/cockpit-guide-reading/journey.mjs`](../../../qa/exploratory/cockpit-guide-reading/journey.mjs)
