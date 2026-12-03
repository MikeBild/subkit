# cockpit-workspace-name-trims-outer-spaces-on-save

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/api/workspace-schemas.ts:10-15  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit controls and verify the actual appearance or saved timezone.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-theme-color-and-name-trim`

**Then (acceptance criteria):**

1. apps/engine/src/api/workspace-schemas.ts:10-15; apps/cockpit/src/features/settings/model/settings-personal.ts:96. Workspace names are trimmed at the edges.

Harness: [`qa/exploratory/cockpit-theme-color-and-name-trim/journey.mjs`](../../../qa/exploratory/cockpit-theme-color-and-name-trim/journey.mjs)
