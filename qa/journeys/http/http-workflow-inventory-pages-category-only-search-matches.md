# http-workflow-inventory-pages-category-only-search-matches

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find category-only workflow matches across pages  
**Who:** Workflow author and catalog reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Set up matching and unrelated workflow categories; query the HTTP inventory with offsets.  
**Read back through:** Engine HTTP with independent member HTTP readback  
**Status:** automated · suite `launcher-http-workflow-inventory-history`

**Then (acceptance criteria):**

1. HTTP API reference lines 112 and 212–216: free text searches categories, total counts all matches, and offset advances through the results.

Harness: [`qa/exploratory/http-workflow-inventory-history/journey.mjs`](../../../qa/exploratory/http-workflow-inventory-history/journey.mjs)
