# cockpit-guide-multiword-search-intersects-heading-and-title

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Combine a title term and a heading term in one search without returning chapters matching only one term.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Combine a title term and a heading term in one search without returning chapters matching only one term.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-search-path-b`

**Then (acceptance criteria):**

1. Two documentation terms return their intersection rather than all guides matching either term.

Harness: [`qa/exploratory/cockpit-guide-search-path-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-search-path-b/journey.mjs)
