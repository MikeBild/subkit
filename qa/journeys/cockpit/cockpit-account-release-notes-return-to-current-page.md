# cockpit-account-release-notes-return-to-current-page

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/execution-identity-and-permission.en.md:52. Changes opens the release notes from the lower-left account menu.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open Changes from the Cockpit account menu and verify that dismissing the dialog keeps the current route.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-account-help`

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/execution-identity-and-permission.en.md:52. Changes opens the release notes from the lower-left account menu.

Harness: [`qa/exploratory/cockpit-account-help/journey.mjs`](../../../qa/exploratory/cockpit-account-help/journey.mjs)
