# cockpit-timezone-empty-search-recovers-in-place

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:71-95  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-auto-language-and-timezone-empty`

**Then (acceptance criteria):**

1. apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:71-95; apps/cockpit/src/lib/timezones.ts:17-20. An unmatched search shows the empty state and a matching replacement restores options without reopening.

Harness: [`qa/exploratory/cockpit-auto-language-and-timezone-empty/journey.mjs`](../../../qa/exploratory/cockpit-auto-language-and-timezone-empty/journey.mjs)
