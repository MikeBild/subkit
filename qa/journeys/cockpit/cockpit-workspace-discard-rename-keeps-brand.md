# cockpit-workspace-discard-rename-keeps-brand

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/cockpit-branding.en.md:22-26 and apps/cockpit/src/features/settings/ui/settings-rows.tsx:1073-1080. Discarding a pending rename leaves the saved name, wordmark and title unchanged.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the Cockpit workspace settings and confirm the saved state from a separate HTTP read.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-workspace-edit`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/cockpit-branding.en.md:22-26 and apps/cockpit/src/features/settings/ui/settings-rows.tsx:1073-1080. Discarding a pending rename leaves the saved name, wordmark and title unchanged.

Harness: [`qa/exploratory/cockpit-workspace-edit/journey.mjs`](../../../qa/exploratory/cockpit-workspace-edit/journey.mjs)
