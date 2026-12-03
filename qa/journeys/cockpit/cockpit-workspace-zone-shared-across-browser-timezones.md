# cockpit-workspace-zone-shared-across-browser-timezones

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-62  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-locale-fallback-and-workspace-zone`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-62; apps/cockpit/src/features/settings/ui/settings-workspace.tsx:105-117. The workspace timezone is a shared setting.

Harness: [`qa/exploratory/cockpit-locale-fallback-and-workspace-zone/journey.mjs`](../../../qa/exploratory/cockpit-locale-fallback-and-workspace-zone/journey.mjs)
