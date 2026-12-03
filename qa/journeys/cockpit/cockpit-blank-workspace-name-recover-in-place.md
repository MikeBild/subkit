# cockpit-blank-workspace-name-recover-in-place

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/api/workspace-schemas.ts:10-15 and apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-106. A blank name is rejected and a corrected value can be saved without leaving the form.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-theme-and-name-validation`

**Then (acceptance criteria):**

1. apps/engine/src/api/workspace-schemas.ts:10-15 and apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-106. A blank name is rejected and a corrected value can be saved without leaving the form.

Harness: [`qa/exploratory/cockpit-theme-and-name-validation/journey.mjs`](../../../qa/exploratory/cockpit-theme-and-name-validation/journey.mjs)
