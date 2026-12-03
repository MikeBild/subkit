# cockpit-compact-account-menu-language-is-directly-selectable

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/app/shell.tsx:453-462,496-512. The mobile account menu exposes language choices directly.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-compact-language-and-reverted-name`

**Then (acceptance criteria):**

1. apps/cockpit/src/app/shell.tsx:453-462,496-512. The mobile account menu exposes language choices directly.

Harness: [`qa/exploratory/cockpit-compact-language-and-reverted-name/journey.mjs`](../../../qa/exploratory/cockpit-compact-language-and-reverted-name/journey.mjs)
