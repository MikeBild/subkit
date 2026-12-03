# cockpit-guide-browser-back-restores-index-filter

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Browser Back after visiting a documentation result restores the prior search and its result set.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit documentation controls and verify the rendered state.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-accessibility`

**Then (acceptance criteria):**

1. Browser Back after visiting a documentation result restores the prior search and its result set.

Harness: [`qa/exploratory/cockpit-guide-accessibility/journey.mjs`](../../../qa/exploratory/cockpit-guide-accessibility/journey.mjs)
