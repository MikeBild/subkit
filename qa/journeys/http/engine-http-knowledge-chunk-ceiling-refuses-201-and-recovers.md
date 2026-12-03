# engine-http-knowledge-chunk-ceiling-refuses-201-and-recovers

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an oversized chunk page and recover at the documented maximum.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject an oversized chunk page and recover at the documented maximum.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-knowledge-content-b`

**Then (acceptance criteria):**

1. A limit above 200 returns a bad request, and the maximum accepted limit reopens the same persisted chunks.

Harness: [`qa/exploratory/engine-http-knowledge-content-b/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-content-b/journey.mjs)
