# engine-http-file-catalog-content-type-sort

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Sort by stored MIME type rather than suffix  
**Who:** File catalog reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Sort by stored MIME type rather than suffix  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-file-inventory-b`

**Then (acceptance criteria):**

1. Media-type sorting uses persisted MIME values, not an absent filename extension

Harness: [`qa/exploratory/engine-http-file-inventory-b/journey.mjs`](../../../qa/exploratory/engine-http-file-inventory-b/journey.mjs)
