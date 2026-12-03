# cockpit-workspace-returning-name-to-original-clears-dirty-state

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/features/settings/ui/settings-rows.tsx:1052-1089. Returning the workspace name to its saved value leaves no change to save.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-compact-language-and-reverted-name`

**Then (acceptance criteria):**

1. apps/cockpit/src/features/settings/ui/settings-rows.tsx:1052-1089. Returning the workspace name to its saved value leaves no change to save.

Harness: [`qa/exploratory/cockpit-compact-language-and-reverted-name/journey.mjs`](../../../qa/exploratory/cockpit-compact-language-and-reverted-name/journey.mjs)
