# http-execution-stats-empty-window-fill-selection

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Default fill includes empty hours with zero counts, and fill=none omits all empty buckets.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query execution reports with a bearer key and cross-check the contract through an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-execution-stats`

**Then (acceptance criteria):**

1. Default fill includes empty hours with zero counts, and fill=none omits all empty buckets.

Harness: [`qa/exploratory/http-execution-stats/journey.mjs`](../../../qa/exploratory/http-execution-stats/journey.mjs)
