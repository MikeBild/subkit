# engine-http-notification-rule-clears-source-filter-to-null

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clear a previously saved request source restriction without clearing its other match settings.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Clear a previously saved request source restriction without clearing its other match settings.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-rule-controls-b`

**Then (acceptance criteria):**

1. Patching the source selector to null removes the saved source restriction and retains event, workflow and target settings.

Harness: [`qa/exploratory/engine-http-rule-controls-b/journey.mjs`](../../../qa/exploratory/engine-http-rule-controls-b/journey.mjs)
