# cross-notification-cli-channel-patch-preserves-siblings

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Change a single channel property while preserving unaffected fields and the sibling channel.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Change a single channel property while preserving unaffected fields and the sibling channel.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-notifications-b`

**Then (acceptance criteria):**

1. Changing only the channel severity retains all other channel properties and does not affect a second channel.

Harness: [`qa/exploratory/cross-notifications-b/journey.mjs`](../../../qa/exploratory/cross-notifications-b/journey.mjs)
