# cockpit-workspace-rename-refreshes-branded-title

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rename a branded workspace and see its new name after reload  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save a Unicode workspace name in Cockpit and reload.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-workspace-name`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/cockpit-branding.en.md:22-26. Saving the workspace name in Cockpit updates the branded wordmark and browser title after reload.

Harness: [`qa/exploratory/cockpit-workspace-name/journey.mjs`](../../../qa/exploratory/cockpit-workspace-name/journey.mjs)
