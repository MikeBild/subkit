# cockpit-guide-highlight-only-the-current-section-in-toc

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Switch headings inside a guide and see the current indicator move to the selected heading.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Switch headings inside a guide and see the current indicator move to the selected heading.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-navigation-b`

**Then (acceptance criteria):**

1. Opening the copied heading address lands at the requested section and its Contents entry remains marked as current until the reader navigates or scrolls.

Harness: [`qa/exploratory/cockpit-guide-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation-b/journey.mjs)
