# http-execution-stats-minute-window-cap-and-coarser-recovery

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Minute reports accept 24 hours, reject a longer window, and the same window remains readable with hour resolution.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Query execution reports with a bearer key and cross-check the contract through an independent session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-execution-stats`

**Then (acceptance criteria):**

1. Minute reports accept 24 hours, reject a longer window, and the same window remains readable with hour resolution.

Harness: [`qa/exploratory/http-execution-stats/journey.mjs`](../../../qa/exploratory/http-execution-stats/journey.mjs)
