# cockpit-notification-rule-grouping-reflects-active-state

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Group the same rules by active state without losing a row.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Group the same rules by active state without losing a row.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-notification-rules-b`

**Then (acceptance criteria):**

1. State grouping displays both rules in their persisted Active and Paused groups.

Harness: [`qa/exploratory/cockpit-notification-rules-b/journey.mjs`](../../../qa/exploratory/cockpit-notification-rules-b/journey.mjs)
