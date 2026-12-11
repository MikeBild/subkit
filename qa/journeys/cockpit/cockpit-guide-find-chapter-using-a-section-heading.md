# cockpit-guide-find-chapter-using-a-section-heading

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a guide from a term that only occurs in one of its section headings and open the selected chapter.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find a guide from a term that only occurs in one of its section headings and open the selected chapter.  
**Read back through:** Cockpit and Engine HTTP  
**Status:** automated · suite `launcher-cockpit-guide-navigation-b`

**Then (acceptance criteria):**

1. Searching for a heading phrase that is absent from the title and summary still returns and opens the Desktop sign-in guide.

Harness: [`qa/exploratory/cockpit-guide-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation-b/journey.mjs)
