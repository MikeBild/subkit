# intake-collector-rejects-request-id-reused-for-different-content

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve the original when a collection request ID is used for a changed record  
**Who:** Intake contributor  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Capture one item, send a different body with the same request ID, and list the category under a second member identity.  
**Read back through:** Intake HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reject a collection request that reuses an earlier request ID with different content. Reopen the original and verify the rejected content created no second item.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
