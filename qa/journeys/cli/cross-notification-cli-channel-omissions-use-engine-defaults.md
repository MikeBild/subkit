# cross-notification-cli-channel-omissions-use-engine-defaults

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile the CLI create omissions with persisted severity and rate defaults.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reconcile the CLI create omissions with persisted severity and rate defaults.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-notifications-b`

**Then (acceptance criteria):**

1. A CLI channel created without severity or rate reopens with info and a rate of 60.

Harness: [`qa/exploratory/cross-notifications-b/journey.mjs`](../../../qa/exploratory/cross-notifications-b/journey.mjs)
