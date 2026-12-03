# cockpit-timezone-dismissing-search-keeps-pending-selection

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:35-45,80-92  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-language-priority-and-pending-zone`

**Then (acceptance criteria):**

1. apps/cockpit/src/components/cockpit/patterns/timezone-select.tsx:35-45,80-92; apps/cockpit/src/features/settings/ui/settings-workspace.tsx:105-117. Closing a later search does not replace the pending selection.

Harness: [`qa/exploratory/cockpit-language-priority-and-pending-zone/journey.mjs`](../../../qa/exploratory/cockpit-language-priority-and-pending-zone/journey.mjs)
