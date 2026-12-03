# engine-http-notification-rule-create-inactive-keeps-destination

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Prepare an explicitly inactive rule and verify it is saved with its target.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Prepare an explicitly inactive rule and verify it is saved with its target.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rule-controls-b`

**Then (acceptance criteria):**

1. An explicitly inactive rule is persisted as inactive at the requested destination while a separately active control stays active.

Harness: [`qa/exploratory/engine-http-rule-controls-b/journey.mjs`](../../../qa/exploratory/engine-http-rule-controls-b/journey.mjs)
