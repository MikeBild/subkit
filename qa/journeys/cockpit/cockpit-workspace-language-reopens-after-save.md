# cockpit-workspace-language-reopens-after-save

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/api/operations/identity-workspace.ts:121-153  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-workspace-locale`

**Then (acceptance criteria):**

1. apps/engine/src/api/operations/identity-workspace.ts:121-153; apps/cockpit/src/features/settings/ui/settings-workspace.tsx:118-147. Workspace language saved in Cockpit is returned by Engine and shown after reload.

Harness: [`qa/exploratory/cockpit-workspace-locale/journey.mjs`](../../../qa/exploratory/cockpit-workspace-locale/journey.mjs)
