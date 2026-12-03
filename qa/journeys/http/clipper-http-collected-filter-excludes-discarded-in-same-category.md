# clipper-http-collected-filter-excludes-discarded-in-same-category

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Combining a category and collected state returns only matching clips after one peer is discarded.  
**Who:** Inbox curator  
**Given:** Synthetic clips and notes with separate writer and reader identities.  
**When:** Create synthetic captures or notes through Engine HTTP and verify inbox state through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Combining a category and collected state returns only matching clips after one peer is discarded.

Harness: [`qa/exploratory/clipper-state-and-desktop-mention/journey.mjs`](../../../qa/exploratory/clipper-state-and-desktop-mention/journey.mjs)
