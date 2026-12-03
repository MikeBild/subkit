# engine-http-file-catalog-created-order-offset-pages

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read ascending creation-time pages using offset without losing entries  
**Who:** File catalog reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read ascending creation-time pages using offset without losing entries  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-file-inventory-b`

**Then (acceptance criteria):**

1. Ascending creation-time offset pages reproduce the independent three-file chronology

Harness: [`qa/exploratory/engine-http-file-inventory-b/journey.mjs`](../../../qa/exploratory/engine-http-file-inventory-b/journey.mjs)
