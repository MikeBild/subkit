# cockpit-workspace-name-input-stops-at-limit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/api/workspace-schemas.ts:10-15  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-language-name-controls`

**Then (acceptance criteria):**

1. apps/engine/src/api/workspace-schemas.ts:10-15; apps/cockpit/src/features/settings/ui/settings-workspace.tsx:88-101. The name control accepts at most 120 characters and saves the visible value.

Harness: [`qa/exploratory/cockpit-language-name-controls/journey.mjs`](../../../qa/exploratory/cockpit-language-name-controls/journey.mjs)
