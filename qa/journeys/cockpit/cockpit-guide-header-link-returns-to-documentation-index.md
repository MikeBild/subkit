# cockpit-guide-header-link-returns-to-documentation-index

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use a chapter’s own back link to return to the documentation index and open another chapter.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use a chapter’s own back link to return to the documentation index and open another chapter.  
**Read back through:** Cockpit and Engine HTTP  
**Status:** automated · suite `launcher-cockpit-guide-navigation-b`

**Then (acceptance criteria):**

1. The visible documentation link in a chapter header returns to the index, from which a different chapter can be opened.

Harness: [`qa/exploratory/cockpit-guide-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation-b/journey.mjs)
