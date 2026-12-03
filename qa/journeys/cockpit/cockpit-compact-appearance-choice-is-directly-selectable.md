# cockpit-compact-appearance-choice-is-directly-selectable

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/app/shell.tsx:463-470,521-545  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-compact-theme-and-unsaved-reload`

**Then (acceptance criteria):**

1. apps/cockpit/src/app/shell.tsx:463-470,521-545; apps/cockpit/src/lib/theme-store.ts:21-25. Compact mode exposes the appearance controls directly.

Harness: [`qa/exploratory/cockpit-compact-theme-and-unsaved-reload/journey.mjs`](../../../qa/exploratory/cockpit-compact-theme-and-unsaved-reload/journey.mjs)
