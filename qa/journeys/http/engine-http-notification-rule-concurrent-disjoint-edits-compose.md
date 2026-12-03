# engine-http-notification-rule-concurrent-disjoint-edits-compose

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use independent operators to change separate rule fields concurrently and verify both edits persist.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use independent operators to change separate rule fields concurrently and verify both edits persist.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rule-controls-b`

**Then (acceptance criteria):**

1. Concurrent partial edits to severity and event pattern are both preserved in the same rule.

Harness: [`qa/exploratory/engine-http-rule-controls-b/journey.mjs`](../../../qa/exploratory/engine-http-rule-controls-b/journey.mjs)
