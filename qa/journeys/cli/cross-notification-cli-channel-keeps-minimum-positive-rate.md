# cross-notification-cli-channel-keeps-minimum-positive-rate

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Set the minimum positive rate via CLI and reopen the exact persisted channel.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Set the minimum positive rate via CLI and reopen the exact persisted channel.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-notifications-b`

**Then (acceptance criteria):**

1. The CLI accepts the minimum positive channel rate of one and HTTP persists it.

Harness: [`qa/exploratory/cross-notifications-b/journey.mjs`](../../../qa/exploratory/cross-notifications-b/journey.mjs)
