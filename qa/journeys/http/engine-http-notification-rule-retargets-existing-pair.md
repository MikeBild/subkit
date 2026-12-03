# engine-http-notification-rule-retargets-existing-pair

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Move an existing rule to a different workspace and channel while retaining its identity and matching settings.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Move an existing rule to a different workspace and channel while retaining its identity and matching settings.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rule-controls-b`

**Then (acceptance criteria):**

1. Replacing a target workspace and channel updates that rule in place and does not change its matching fields.

Harness: [`qa/exploratory/engine-http-rule-controls-b/journey.mjs`](../../../qa/exploratory/engine-http-rule-controls-b/journey.mjs)
