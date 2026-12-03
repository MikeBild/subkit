# cockpit-timezone-search-matches-multitoken-city

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/lib/timezones.ts:17-24  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-system-theme-and-city-search`

**Then (acceptance criteria):**

1. apps/cockpit/src/lib/timezones.ts:17-24; apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:71-94. A case-insensitive city search with spaces finds the matching IANA timezone and saves it.

Harness: [`qa/exploratory/cockpit-system-theme-and-city-search/journey.mjs`](../../../qa/exploratory/cockpit-system-theme-and-city-search/journey.mjs)
