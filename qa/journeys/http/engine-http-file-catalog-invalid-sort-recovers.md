# engine-http-file-catalog-invalid-sort-recovers

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an unrecognized sort and recover with a documented sort  
**Who:** File catalog reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject an unrecognized sort and recover with a documented sort  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-file-inventory-b`

**Then (acceptance criteria):**

1. An unknown sort is rejected with a validation response while the valid query still returns the unchanged inventory

Harness: [`qa/exploratory/engine-http-file-inventory-b/journey.mjs`](../../../qa/exploratory/engine-http-file-inventory-b/journey.mjs)
