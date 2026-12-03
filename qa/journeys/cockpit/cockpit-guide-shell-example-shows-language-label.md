# cockpit-guide-shell-example-shows-language-label

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A fenced Bash example displays its language and real shell text in Cockpit.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit documentation controls and verify the rendered state.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-accessibility`

**Then (acceptance criteria):**

1. A fenced Bash example displays its language and real shell text in Cockpit.

Harness: [`qa/exploratory/cockpit-guide-accessibility/journey.mjs`](../../../qa/exploratory/cockpit-guide-accessibility/journey.mjs)
