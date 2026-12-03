# cockpit-workspace-discard-timezone-change

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-60  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-workspace-locale`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-60; apps/cockpit/src/features/settings/ui/settings-rows.tsx:1073-1080. Discarding an unsaved timezone selection restores the saved setting.

Harness: [`qa/exploratory/cockpit-workspace-locale/journey.mjs`](../../../qa/exploratory/cockpit-workspace-locale/journey.mjs)
