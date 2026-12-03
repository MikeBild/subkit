# engine-http-knowledge-stale-document-editor-refreshes-before-retry

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from a version conflict after a different editor saved the source.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Recover from a version conflict after a different editor saved the source.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-knowledge-content-b`

**Then (acceptance criteria):**

1. The stale editor receives a version conflict with no change, then can resubmit explicitly using the refreshed version.

Harness: [`qa/exploratory/engine-http-knowledge-content-b/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-content-b/journey.mjs)
