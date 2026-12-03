# cockpit-system-theme-follows-changing-browser

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/lib/theme-store.ts:21-25,31-51. System appearance tracks the browser preference after an explicit choice is cleared.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-system-theme-and-city-search`

**Then (acceptance criteria):**

1. apps/cockpit/src/lib/theme-store.ts:21-25,31-51. System appearance tracks the browser preference after an explicit choice is cleared.

Harness: [`qa/exploratory/cockpit-system-theme-and-combined-save/journey.mjs`](../../../qa/exploratory/cockpit-system-theme-and-combined-save/journey.mjs)
