# cockpit-workspace-combined-name-and-zone-save

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/api/workspace-schemas.ts:29-36  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-system-theme-and-combined-save`

**Then (acceptance criteria):**

1. apps/engine/src/api/workspace-schemas.ts:29-36; apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-60. A single workspace save persists the selected name and timezone.

Harness: [`qa/exploratory/cockpit-system-theme-and-combined-save/journey.mjs`](../../../qa/exploratory/cockpit-system-theme-and-combined-save/journey.mjs)
