# cross-notification-cli-rule-default-name-keeps-event-list

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verify the default rule name mirrors a comma-separated event list.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Verify the default rule name mirrors a comma-separated event list.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-notifications-b`

**Then (acceptance criteria):**

1. A comma-separated event pattern is stored unchanged and is also the default rule name.

Harness: [`qa/exploratory/cross-notifications-b/journey.mjs`](../../../qa/exploratory/cross-notifications-b/journey.mjs)
