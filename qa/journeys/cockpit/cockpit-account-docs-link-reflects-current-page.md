# cockpit-account-docs-link-reflects-current-page

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open Help and identify the current guide section  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open Help from the account menu, choose the web clipper guide, select two sections and reopen the last deep link in a fresh tab.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-account-help`

**Then (acceptance criteria):**

1. Help opens the installation documentation index. The active section alone carries aria-current="page" and its deep link reopens the same section.

Harness: [`qa/exploratory/cockpit-account-help/journey.mjs`](../../../qa/exploratory/cockpit-account-help/journey.mjs)
