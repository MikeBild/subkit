# cockpit-automatic-language-falls-back-for-unsupported-browser

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/lib/locale-store.ts:21-41. Automatic language uses English when no supported browser language is available.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-locale-fallback-and-workspace-zone`

**Then (acceptance criteria):**

1. apps/cockpit/src/lib/locale-store.ts:21-41. Automatic language uses English when no supported browser language is available.

Harness: [`qa/exploratory/cockpit-locale-fallback-and-workspace-zone/journey.mjs`](../../../qa/exploratory/cockpit-locale-fallback-and-workspace-zone/journey.mjs)
