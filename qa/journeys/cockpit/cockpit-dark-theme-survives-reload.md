# cockpit-dark-theme-survives-reload

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/app/shell.tsx:463-470,529-548 and apps/cockpit/src/lib/theme.ts:18-42. Dark appearance stays active after reload.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-theme-and-name-validation`

**Then (acceptance criteria):**

1. apps/cockpit/src/app/shell.tsx:463-470,529-548 and apps/cockpit/src/lib/theme.ts:18-42. Dark appearance stays active after reload.

Harness: [`qa/exploratory/cockpit-theme-and-name-validation/journey.mjs`](../../../qa/exploratory/cockpit-theme-and-name-validation/journey.mjs)
