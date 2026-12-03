# engine-http-notification-channel-create-inactive-follows-explicit-state

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Prepare a channel inactive with a separately enabled control and reopen both states.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Prepare a channel inactive with a separately enabled control and reopen both states.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rule-controls-b`

**Then (acceptance criteria):**

1. An explicit initial inactive state is retained on readback and does not affect a separate previously active channel.

Harness: [`qa/exploratory/engine-http-rule-controls-b/journey.mjs`](../../../qa/exploratory/engine-http-rule-controls-b/journey.mjs)
