# cockpit-auto-language-restores-browser-locale

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/lib/locale-store.ts:21-27,35-41,64-69. Choosing automatic language clears the override and uses the browser locale.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-auto-language-and-timezone-empty`

**Then (acceptance criteria):**

1. apps/cockpit/src/lib/locale-store.ts:21-27,35-41,64-69. Choosing automatic language clears the override and uses the browser locale.

Harness: [`qa/exploratory/cockpit-auto-language-and-timezone-empty/journey.mjs`](../../../qa/exploratory/cockpit-auto-language-and-timezone-empty/journey.mjs)
