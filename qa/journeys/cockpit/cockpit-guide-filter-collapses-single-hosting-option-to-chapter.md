# cockpit-guide-filter-collapses-single-hosting-option-to-chapter

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find one hosting branch in a filtered index without offering the nonmatching branch.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find one hosting branch in a filtered index without offering the nonmatching branch.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-search-path-b`

**Then (acceptance criteria):**

1. Searching for the self-hosted guide shows it as an ordinary chapter and omits the other hosting option rather than leaving a one-option choice group.

Harness: [`qa/exploratory/cockpit-guide-search-path-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-search-path-b/journey.mjs)
