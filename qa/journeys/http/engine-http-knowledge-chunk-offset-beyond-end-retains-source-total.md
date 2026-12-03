# engine-http-knowledge-chunk-offset-beyond-end-retains-source-total

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read beyond the last chunk and verify the source count does not change.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read beyond the last chunk and verify the source count does not change.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-knowledge-content-b`

**Then (acceptance criteria):**

1. An offset past the last chunk returns an empty page, with the same source identity and full chunk count.

Harness: [`qa/exploratory/engine-http-knowledge-content-b/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-content-b/journey.mjs)
