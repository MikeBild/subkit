# cockpit-appearance-updates-browser-theme-color

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/lib/theme.ts:5-8,28-36. The theme applies matching browser theme-color metadata.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-theme-color-and-name-trim`

**Then (acceptance criteria):**

1. apps/cockpit/src/lib/theme.ts:5-8,28-36. The theme applies matching browser theme-color metadata.

Harness: [`qa/exploratory/cockpit-theme-color-and-name-trim/journey.mjs`](../../../qa/exploratory/cockpit-theme-color-and-name-trim/journey.mjs)
