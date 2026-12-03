# cockpit-workspace-reload-discards-unsaved-name

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-101  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-compact-theme-and-unsaved-reload`

**Then (acceptance criteria):**

1. apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-101; apps/cockpit/src/features/settings/ui/settings-rows.tsx:1077-1089. The name edit is pending until Save.

Harness: [`qa/exploratory/cockpit-compact-theme-and-unsaved-reload/journey.mjs`](../../../qa/exploratory/cockpit-compact-theme-and-unsaved-reload/journey.mjs)
