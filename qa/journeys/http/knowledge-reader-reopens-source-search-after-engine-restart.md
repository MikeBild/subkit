# knowledge-reader-reopens-source-search-after-engine-restart

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen saved knowledge after an Engine restart  
**Who:** Knowledge reader  
**Given:** Isolated signed Engine with synthetic data and independent user readback.  
**When:** After a supervised process restart, find the saved replacement passage using the same query, confirm the superseded passage is absent, and reopen the same source version.  
**Read back through:** Managed Linux process supervisor and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After a supervised process restart, find the saved replacement passage using the same query, confirm the superseded passage is absent, and reopen the same source version.

Harness: [`qa/knowledge-search/surfaces-and-recovery.mjs`](../../../qa/knowledge-search/surfaces-and-recovery.mjs)
