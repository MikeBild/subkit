# cross-notification-cli-rule-name-edit-keeps-routing

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rename a rule with Unicode text while preserving routing metadata.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Rename a rule with Unicode text while preserving routing metadata.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-notifications-b`

**Then (acceptance criteria):**

1. An exact Unicode rule name survives a separate HTTP read without changing the routing fields.

Harness: [`qa/exploratory/cross-notifications-b/journey.mjs`](../../../qa/exploratory/cross-notifications-b/journey.mjs)
