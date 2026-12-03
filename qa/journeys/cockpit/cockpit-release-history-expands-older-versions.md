# cockpit-release-history-expands-older-versions

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/execution-identity-and-permission.en.md:52 and apps/cockpit/src/features/pwa/ui/release-notes-dialog.tsx:20-23,39-56. Changes can show older releases while preserving the currently visible release notes.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open the Cockpit account dialog and verify behavior again after reloading the page.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-install-and-release-history`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/execution-identity-and-permission.en.md:52 and apps/cockpit/src/features/pwa/ui/release-notes-dialog.tsx:20-23,39-56. Changes can show older releases while preserving the currently visible release notes.

Harness: [`qa/exploratory/cockpit-install-and-release-history/journey.mjs`](../../../qa/exploratory/cockpit-install-and-release-history/journey.mjs)
