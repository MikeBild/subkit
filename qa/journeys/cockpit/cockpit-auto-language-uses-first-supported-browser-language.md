# cockpit-auto-language-uses-first-supported-browser-language

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/lib/locale-store.ts:21-27,35-41. Automatic language skips unsupported entries and uses the first supported language.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-language-priority-and-pending-zone`

**Then (acceptance criteria):**

1. apps/cockpit/src/lib/locale-store.ts:21-27,35-41. Automatic language skips unsupported entries and uses the first supported language.

Harness: [`qa/exploratory/cockpit-language-priority-and-pending-zone/journey.mjs`](../../../qa/exploratory/cockpit-language-priority-and-pending-zone/journey.mjs)
