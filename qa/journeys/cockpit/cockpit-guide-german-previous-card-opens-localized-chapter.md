# cockpit-guide-german-previous-card-opens-localized-chapter

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The German previous-chapter card names the preceding guide in German and opens that localized article.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use Cockpit documentation controls and verify the rendered state.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-accessibility`

**Then (acceptance criteria):**

1. The German previous-chapter card names the preceding guide in German and opens that localized article.

Harness: [`qa/exploratory/cockpit-guide-accessibility/journey.mjs`](../../../qa/exploratory/cockpit-guide-accessibility/journey.mjs)
