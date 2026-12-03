# clipper-http-origin-state-category-filters-exclude-each-neighbor

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use all three filters and compare a distinct neighboring item for each excluded dimension.  
**Who:** Inbox operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use all three filters and compare a distinct neighboring item for each excluded dimension.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-attachment-filters-b`

**Then (acceptance criteria):**

1. Combining category, origin and state filters excludes a distinct control for each dimension independently.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs)
