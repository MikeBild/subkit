# cockpit-explicit-light-ignores-browser-dark-preference

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/lib/theme-store.ts:21-25,31-51. Explicit light appearance overrides a dark browser preference.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-appearance-and-picker-reset`

**Then (acceptance criteria):**

1. apps/cockpit/src/lib/theme-store.ts:21-25,31-51. Explicit light appearance overrides a dark browser preference.

Harness: [`qa/exploratory/cockpit-appearance-and-picker-reset/journey.mjs`](../../../qa/exploratory/cockpit-appearance-and-picker-reset/journey.mjs)
