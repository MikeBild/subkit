# engine-http-file-catalog-sort-filename-reverses-membership-stably

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reverse filename ordering without changing the inventory  
**Who:** File catalog reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reverse filename ordering without changing the inventory  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-file-inventory-b`

**Then (acceptance criteria):**

1. Filename sort reverses the order without changing any inventory member

Harness: [`qa/exploratory/engine-http-file-inventory-b/journey.mjs`](../../../qa/exploratory/engine-http-file-inventory-b/journey.mjs)
