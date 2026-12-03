# engine-http-file-catalog-category-search-intersection

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Search within one category and exclude keyword matches in another  
**Who:** File catalog reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Search within one category and exclude keyword matches in another  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-file-inventory-b`

**Then (acceptance criteria):**

1. The keyword query and selected category both constrain the returning files

Harness: [`qa/exploratory/engine-http-file-inventory-b/journey.mjs`](../../../qa/exploratory/engine-http-file-inventory-b/journey.mjs)
