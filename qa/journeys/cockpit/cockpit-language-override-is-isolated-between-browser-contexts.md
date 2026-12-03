# cockpit-language-override-is-isolated-between-browser-contexts

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/lib/locale-store.ts:21-41,64-69. An explicit browser language does not change another browser profile.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-keyboard-zone-and-language-isolation`

**Then (acceptance criteria):**

1. apps/cockpit/src/lib/locale-store.ts:21-41,64-69. An explicit browser language does not change another browser profile.

Harness: [`qa/exploratory/cockpit-keyboard-zone-and-language-isolation/journey.mjs`](../../../qa/exploratory/cockpit-keyboard-zone-and-language-isolation/journey.mjs)
