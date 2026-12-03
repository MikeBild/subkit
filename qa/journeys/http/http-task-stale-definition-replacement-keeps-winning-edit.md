# http-task-stale-definition-replacement-keeps-winning-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a stale replacement from a concurrent editor without undoing the first saved task definition.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject a stale replacement from a concurrent editor without undoing the first saved task definition.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-task-catalog-b`

**Then (acceptance criteria):**

1. A revision conflict rejects the stale replacement and independent readback confirms the first accepted edit.

Harness: [`qa/exploratory/engine-http-task-catalog-b/journey.mjs`](../../../qa/exploratory/engine-http-task-catalog-b/journey.mjs)
